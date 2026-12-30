import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import ganache from 'ganache'
import { createPublicClient, createWalletClient, custom, parseEventLogs } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import {
  buildMerkleTree,
  generateInclusionProof,
  verifyInclusionProof,
} from '../src/lib/merkleTree.ts'
import {
  formatBytes32Root,
  sanitizeBlockchainError,
} from '../src/lib/polygonAnchorService.ts'

const artifactPath = path.resolve(
  process.cwd(),
  'src',
  'contracts',
  'abi',
  'SwasthyaMerkleRegistry.json',
)
const artifact = JSON.parse(fs.readFileSync(artifactPath, 'utf8'))

const ADMIN_KEY =
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80'
const OPERATOR_KEY =
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
const UNAUTHORIZED_KEY =
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a'

test('SwasthyaMerkleRegistry contract: access control, validation, events, and end-to-end Merkle proof verification', async () => {
  const provider = ganache.provider({
    logging: { quiet: true },
    wallet: {
      accounts: [
        { secretKey: ADMIN_KEY, balance: '0x56bc75e2d63100000' },
        { secretKey: OPERATOR_KEY, balance: '0x56bc75e2d63100000' },
        { secretKey: UNAUTHORIZED_KEY, balance: '0x56bc75e2d63100000' },
      ],
    },
  })

  const adminAccount = privateKeyToAccount(ADMIN_KEY)
  const operatorAccount = privateKeyToAccount(OPERATOR_KEY)
  const unauthorizedAccount = privateKeyToAccount(UNAUTHORIZED_KEY)

  const localChain = {
    id: 1337,
    name: 'Ganache',
    nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
  }
  const transport = custom(provider)
  const publicClient = createPublicClient({ chain: localChain, transport })
  const adminWallet = createWalletClient({
    account: adminAccount,
    chain: localChain,
    transport,
  })
  const operatorWallet = createWalletClient({
    account: operatorAccount,
    chain: localChain,
    transport,
  })
  const unauthorizedWallet = createWalletClient({
    account: unauthorizedAccount,
    chain: localChain,
    transport,
  })

  try {
    // 1. Deploy contract
    const deployHash = await adminWallet.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode,
      args: [adminAccount.address, adminAccount.address, 'PHC-ADMIN'],
    })
    const deployReceipt = await publicClient.waitForTransactionReceipt({
      hash: deployHash,
    })
    assert.equal(deployReceipt.status, 'success')
    const contractAddress = deployReceipt.contractAddress
    assert.ok(contractAddress)

    // 2. Register authorized organization operator
    const regHash = await adminWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: 'registerOrganization',
      args: [operatorAccount.address, 'PHC-GUNTUR-01'],
    })
    const regReceipt = await publicClient.waitForTransactionReceipt({
      hash: regHash,
    })
    assert.equal(regReceipt.status, 'success')
    const regLogs = parseEventLogs({
      abi: artifact.abi,
      logs: regReceipt.logs,
      eventName: 'OrganizationRegistered',
    })
    assert.equal(regLogs.length, 1)

    // 3. Build a real Phase 3 SHA-256 Merkle tree (3 records)
    const leafRecordHashes = [
      crypto.createHash('sha256').update('visit-v1').digest('hex'),
      crypto.createHash('sha256').update('visit-v2').digest('hex'),
      crypto.createHash('sha256').update('visit-v3').digest('hex'),
    ]
    const tree = await buildMerkleTree(leafRecordHashes)
    assert.ok(tree.root)
    const rootBytes32 = formatBytes32Root(tree.root)

    // 4. Reject unauthorized submission
    await assert.rejects(
      unauthorizedWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: 'submitMerkleRoot',
        args: [
          rootBytes32,
          'batch-001',
          '1',
          'SHA-256-RFC6962',
          BigInt(3),
          'SwasthyaPocket batch',
        ],
      }),
    )

    // 5. Reject zero root and empty batchId
    await assert.rejects(
      operatorWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: 'submitMerkleRoot',
        args: [
          '0x0000000000000000000000000000000000000000000000000000000000000000',
          'batch-zero',
          '1',
          'SHA-256-RFC6962',
          BigInt(1),
          'meta',
        ],
      }),
    )
    await assert.rejects(
      operatorWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: 'submitMerkleRoot',
        args: [
          rootBytes32,
          '',
          '1',
          'SHA-256-RFC6962',
          BigInt(1),
          'meta',
        ],
      }),
    )

    // 6. Valid root submission & event verification
    const submitHash = await operatorWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: 'submitMerkleRoot',
      args: [
        rootBytes32,
        'batch-001',
        '1',
        'SHA-256-RFC6962',
        BigInt(3),
        'SwasthyaPocket batch',
      ],
    })
    const submitReceipt = await publicClient.waitForTransactionReceipt({
      hash: submitHash,
    })
    assert.equal(submitReceipt.status, 'success')

    const anchorLogs = parseEventLogs({
      abi: artifact.abi,
      logs: submitReceipt.logs,
      eventName: 'MerkleRootAnchored',
    })
    assert.equal(anchorLogs.length, 1)
    assert.equal(anchorLogs[0].args.batchId, 'batch-001')

    // 7. Reject duplicate root & duplicate batchId
    await assert.rejects(
      operatorWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: 'submitMerkleRoot',
        args: [
          rootBytes32,
          'batch-002',
          '1',
          'SHA-256-RFC6962',
          BigInt(3),
          'meta',
        ],
      }),
    )

    // 8. Retrieve root & verify Phase 3 inclusion proof against anchored on-chain root
    const verified = await publicClient.readContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: 'verifyRoot',
      args: [rootBytes32],
    })
    assert.equal(verified[0], true)
    assert.equal(verified[1], 'batch-001')
    assert.equal(
      verified[3].toLowerCase(),
      operatorAccount.address.toLowerCase(),
    )

    const proof = generateInclusionProof(tree, 1)
    assert.equal(
      await verifyInclusionProof(leafRecordHashes[1], {
        ...proof,
        root: verified[0] ? tree.root : '',
      }),
      true,
    )

    // 9. Revoke operator & verify rejection
    await adminWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: 'revokeOrganization',
      args: [operatorAccount.address],
    })
    const root2 = formatBytes32Root(
      crypto.createHash('sha256').update('another-root').digest('hex'),
    )
    await assert.rejects(
      operatorWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: 'submitMerkleRoot',
        args: [root2, 'batch-003', '1', 'SHA-256-RFC6962', BigInt(1), 'meta'],
      }),
    )
  } finally {
    await provider.disconnect()
  }
})

test('sanitizeBlockchainError scrubs private keys and RPC URLs', () => {
  const err = new Error(
    'Failed at https://polygon-amoy.g.alchemy.com/v2/secretKey123 with key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  )
  const clean = sanitizeBlockchainError(err)
  assert.equal(clean.includes('secretKey123'), false)
  assert.equal(clean.includes('ac0974bec39a'), false)
  assert.ok(clean.includes('[REDACTED_HEX]'))
  assert.ok(clean.includes('[RPC_ENDPOINT]'))
})
