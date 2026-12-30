import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  authorizeRbacAccess,
  checkIdentityRateLimit,
  grantPatientConsent,
  registerDidIdentity,
  requestBreakGlassAccess,
  reviewProfessionalVerification,
  revokeCredentialById,
  revokePatientConsent,
  rotateDidKey,
  signRecordForDid,
  submitProfessionalVerification,
  verifyAuditChainIntegrity,
  verifyCredentialFromStore,
  verifyRecordSignatureAgainstDid,
} from '../src/lib/identityRbacStore.ts'

test('DID registration, professional verification, VC issuance/revocation/expiry, key rotation, RBAC, consent, break-glass, and tamper-evident audit', async () => {
  const tmpStore = path.join(
    os.tmpdir(),
    `zaomni-id-${Date.now()}-${Math.random().toString(36).slice(2)}.json`,
  )

  try {
    // 1. Register Clinic Admin, System Admin, Doctor (pending), Other-Clinic Doctor, and Patient
    const { didDoc: clinicAdmin } = await registerDidIdentity({
      kind: 'professional',
      role: 'clinic_admin',
      clinicId: 'PHC-TENALI',
      initialStatus: 'active',
      storePath: tmpStore,
    })
    const { didDoc: sysAdmin } = await registerDidIdentity({
      kind: 'professional',
      role: 'system_admin',
      clinicId: null,
      initialStatus: 'active',
      storePath: tmpStore,
    })
    const { didDoc: doctor } = await registerDidIdentity({
      kind: 'professional',
      role: 'doctor',
      clinicId: 'PHC-TENALI',
      storePath: tmpStore, // defaults to pending
    })
    assert.equal(doctor.status, 'pending')

    const { didDoc: otherClinicDoc } = await registerDidIdentity({
      kind: 'professional',
      role: 'doctor',
      clinicId: 'PHC-OTHER',
      initialStatus: 'active',
      storePath: tmpStore,
    })
    const { didDoc: patient } = await registerDidIdentity({
      kind: 'patient',
      role: 'patient',
      clinicId: 'PHC-TENALI',
      storePath: tmpStore,
    })

    // Duplicate DID rejected
    await assert.rejects(
      registerDidIdentity({
        rawId: doctor.id.split(':').pop(),
        kind: 'professional',
        role: 'doctor',
        clinicId: 'PHC-TENALI',
        storePath: tmpStore,
      }),
      /already registered/i,
    )

    // Pending doctor cannot access clinical records
    const pendingAccess = await authorizeRbacAccess({
      actorDid: doctor.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(pendingAccess.allowed, false)

    // 2. Professional verification workflow (never auto-verified)
    await assert.rejects(
      submitProfessionalVerification({
        professionalDid: doctor.id,
        fullName: 'Dr. Anitha Rao',
        registrationNumber: '',
        issuingAuthority: '',
        jurisdiction: 'AP',
        clinicId: 'PHC-TENALI',
        documentRef: 'doc-1',
        storePath: tmpStore,
      }),
      /required/,
    )

    const sub = await submitProfessionalVerification({
      professionalDid: doctor.id,
      fullName: 'Dr. Anitha Rao',
      registrationNumber: 'APMC-12345',
      issuingAuthority: 'Andhra Pradesh Medical Council',
      jurisdiction: 'Andhra Pradesh',
      clinicId: 'PHC-TENALI',
      documentRef: 'doc-hash-001',
      storePath: tmpStore,
    })
    assert.equal(sub.status, 'pending')

    // Non-admin doctor cannot review verification
    await assert.rejects(
      reviewProfessionalVerification({
        verificationId: sub.id,
        reviewerDid: otherClinicDoc.id,
        approve: true,
        decisionNote: 'Self-approve attempt',
        storePath: tmpStore,
      }),
      /Unauthorized/,
    )

    // Clinic admin approves -> VC issued
    const reviewRes = await reviewProfessionalVerification({
      verificationId: sub.id,
      reviewerDid: clinicAdmin.id,
      approve: true,
      decisionNote: 'Verified',
      storePath: tmpStore,
    })
    assert.equal(reviewRes.submission.status, 'approved')
    assert.ok(reviewRes.credential)

    // 3. Credential verification, expiry, tamper, and revocation
    assert.equal(
      verifyCredentialFromStore({
        credential: reviewRes.credential,
        storePath: tmpStore,
      }).valid,
      true,
    )

    // Tampered credential signature rejected
    const tamperedCred = {
      ...reviewRes.credential,
      credentialSubject: {
        ...reviewRes.credential.credentialSubject,
        role: 'system_admin',
      },
    }
    assert.equal(
      verifyCredentialFromStore({
        credential: tamperedCred,
        storePath: tmpStore,
      }).valid,
      false,
    )

    // Expired credential rejected
    const future = new Date(Date.now() + 400 * 24 * 60 * 60_000)
    assert.equal(
      verifyCredentialFromStore({
        credential: reviewRes.credential,
        storePath: tmpStore,
        now: future,
      }).valid,
      false,
    )

    // 4. Sign record with active key, rotate key, verify historical signature still valid!
    const recordHash = crypto.createHash('sha256').update('visit-p6-v1').digest('hex')
    const sigEnv = await signRecordForDid({
      signerDid: doctor.id,
      recordId: 'visit-p6-1',
      recordVersion: 1,
      recordHash,
      authorClinicianId: 'DOC-01',
      storePath: tmpStore,
    })
    assert.equal(
      verifyRecordSignatureAgainstDid({
        envelope: sigEnv,
        expectedRecordHash: recordHash,
        storePath: tmpStore,
      }).valid,
      true,
    )

    const rotated = await rotateDidKey({ did: doctor.id, storePath: tmpStore })
    assert.notEqual(rotated.newKeyId, sigEnv.keyId)
    assert.equal(
      verifyRecordSignatureAgainstDid({
        envelope: sigEnv,
        expectedRecordHash: recordHash,
        storePath: tmpStore,
      }).valid,
      true,
    )
    // Wrong recordHash rejected
    assert.equal(
      verifyRecordSignatureAgainstDid({
        envelope: sigEnv,
        expectedRecordHash: '0'.repeat(64),
        storePath: tmpStore,
      }).valid,
      false,
    )

    // 5. RBAC: System Admin denied PHI by default; cross-clinic denied; no consent denied
    const sysPhi = await authorizeRbacAccess({
      actorDid: sysAdmin.id,
      action: 'record:read_phi',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(sysPhi.allowed, false)

    const crossClinic = await authorizeRbacAccess({
      actorDid: otherClinicDoc.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(crossClinic.allowed, false)

    const noConsent = await authorizeRbacAccess({
      actorDid: doctor.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(noConsent.allowed, false)

    // 6. Patient Consent Grant -> Allowed -> Expired -> Denied -> Revoked
    const consent = await grantPatientConsent({
      patientDid: patient.id,
      patientCode: 'SP-DEMO-0001',
      providerDid: doctor.id,
      clinicId: 'PHC-TENALI',
      purpose: 'Antenatal follow-up',
      dataScope: 'full_care_record',
      durationMinutes: 30,
      grantedBy: patient.id,
      storePath: tmpStore,
    })

    const withConsent = await authorizeRbacAccess({
      actorDid: doctor.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(withConsent.allowed, true)

    // Expired consent denied (also covers stale offline authorization)
    const afterExpiry = await authorizeRbacAccess({
      actorDid: doctor.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      now: new Date(Date.now() + 60 * 60_000),
      storePath: tmpStore,
    })
    assert.equal(afterExpiry.allowed, false)

    await revokePatientConsent({
      consentId: consent.id,
      actorDid: patient.id,
      storePath: tmpStore,
    })

    // 7. Emergency Break-Glass access requires justification and is audited
    const bg = await requestBreakGlassAccess({
      actorDid: doctor.id,
      patientDid: patient.id,
      clinicId: 'PHC-TENALI',
      justification: 'Acute obstetric hemorrhage emergency triage',
      durationMinutes: 15,
      storePath: tmpStore,
    })
    assert.ok(bg.id)
    const viaBg = await authorizeRbacAccess({
      actorDid: doctor.id,
      action: 'record:read_phi',
      targetClinicId: 'PHC-TENALI',
      targetPatientDid: patient.id,
      storePath: tmpStore,
    })
    assert.equal(viaBg.allowed, true)
    assert.equal(viaBg.viaBreakGlass, true)

    // 8. Credential revocation blocks verification
    await revokeCredentialById({
      credentialId: reviewRes.credential.id,
      actorDid: clinicAdmin.id,
      reason: 'Transfer to another district',
      storePath: tmpStore,
    })
    assert.equal(
      verifyCredentialFromStore({
        credential: reviewRes.credential,
        storePath: tmpStore,
      }).valid,
      false,
    )

    // 9. Tamper-evident audit chain integrity
    const chain = await verifyAuditChainIntegrity(tmpStore)
    assert.equal(chain.valid, true)
    assert.ok(chain.count >= 8)
  } finally {
    if (fs.existsSync(tmpStore)) fs.unlinkSync(tmpStore)
  }
})

test('identity rate limiter blocks bursts above threshold', () => {
  const key = `test-rl-${Date.now()}`
  assert.equal(checkIdentityRateLimit(key, 2, 10_000), true)
  assert.equal(checkIdentityRateLimit(key, 2, 10_000), true)
  assert.equal(checkIdentityRateLimit(key, 2, 10_000), false)
})
