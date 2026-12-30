import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Flex,
  HStack,
  Image,
  Input,
  Select,
  SimpleGrid,
  Text,
  Textarea,
  VStack,
} from '@chakra-ui/react'
import { omniColors } from '@/styles/omniTokens'

interface ImageStudioPanelProps {
  onClose: () => void
  conversationId?: string
}

export default function ImageStudioPanel({ onClose, conversationId = 'default' }: ImageStudioPanelProps) {
  const [mode, setMode] = useState<'generate' | 'edit'>('generate')
  const [caps, setCaps] = useState<any>(null)
  const [prompt, setPrompt] = useState('')
  const [negativePrompt, setNegativePrompt] = useState('')
  const [style, setStyle] = useState('photorealistic')
  const [dimensions, setDimensions] = useState('512x512')
  const [editMode, setEditMode] = useState('enhance')
  const [intensity, setIntensity] = useState('1.25')
  const [sourceImage, setSourceImage] = useState<{ name: string; mime: string; base64: string } | null>(null)
  const [resultImage, setResultImage] = useState<string | null>(null)
  const [resultMime, setResultMime] = useState<string>('image/jpeg')
  const [savedImages, setSavedImages] = useState<any[]>([])
  const [history, setHistory] = useState<any[]>([])
  const [loading, setLoading] = useState(false)
  const [stageText, setStageText] = useState<string | null>(null)
  const [errorText, setErrorText] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)

  const refreshMeta = useCallback(async () => {
    try {
      const [cRes, hRes, gRes] = await Promise.all([
        fetch('/api/v1/ai/image-studio?type=capabilities'),
        fetch('/api/v1/ai/image-studio?type=history'),
        fetch(`/api/v1/ai/image-studio?type=generated&conversationId=${encodeURIComponent(conversationId)}`),
      ])
      if (cRes.ok) setCaps(await cRes.json())
      if (hRes.ok) {
        const hd = await hRes.json()
        if (Array.isArray(hd.jobs)) setHistory(hd.jobs)
      }
      if (gRes.ok) {
        const gd = await gRes.json()
        if (Array.isArray(gd.images)) setSavedImages(gd.images)
      }
    } catch {}
  }, [conversationId])

  useEffect(() => {
    refreshMeta()
    return () => abortRef.current?.abort()
  }, [refreshMeta])

  const handleRun = async () => {
    setErrorText(null)
    setLoading(true)
    setStageText(mode === 'generate' ? 'Submitting request to image engine...' : 'Applying local Pillow edit...')
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      const [w, h] = dimensions.split('x').map((n) => Number(n) || 512)
      const body =
        mode === 'generate'
          ? { action: 'generate', prompt, negativePrompt, style, width: w, height: h, conversationId }
          : {
              action: 'edit',
              editMode,
              prompt,
              intensity: Number(intensity) || 1.25,
              imageBase64: sourceImage?.base64,
              imageMime: sourceImage?.mime || 'image/png',
            }
      const resp = await fetch('/api/v1/ai/image-studio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify(body),
      })
      const data = await resp.json()
      if (!resp.ok) {
        const msg =
          resp.status === 429
            ? data?.error?.message || 'Daily free image quota exhausted.'
            : data?.error?.message || data?.error || `HTTP ${resp.status}`
        throw new Error(msg)
      }
      const b64 = data.imageBase64 || data.image_base64
      const mime = data.mimeType || data.mime_type || 'image/jpeg'
      if (b64) {
        setResultMime(mime)
        setResultImage(`data:${mime};base64,${b64}`)
      }
      await refreshMeta()
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setErrorText(err?.message || 'Image Studio operation failed.')
      }
    } finally {
      setLoading(false)
      setStageText(null)
      abortRef.current = null
    }
  }

  return (
    <Box
      p={4}
      borderRadius="xl"
      bg={omniColors.bgNavyDeep}
      border={`1px solid ${omniColors.accentPurple}`}
      mb={4}
    >
      <Flex justify="space-between" align="center" mb={3} flexWrap="wrap" gap={2}>
        <HStack flexWrap="wrap">
          <Badge colorScheme="purple">AI IMAGE STUDIO</Badge>
          <Badge colorScheme={caps?.generation_ready ? 'green' : 'yellow'}>
            {caps?.generation_ready ? `Provider: ${caps.active_provider || 'ready'}` : 'Generator: Disabled / Unconfigured'}
          </Badge>
          {caps?.quota?.quota_enforced && (
            <Badge colorScheme={caps.quota.quota_exhausted ? 'red' : 'blue'}>
              {`Free Quota: ${caps.quota.remaining_neurons}/${caps.quota.daily_neuron_limit} Neurons`}
            </Badge>
          )}
          <Badge colorScheme={caps?.pillow_editing_ready ? 'teal' : 'gray'}>
            {caps?.pillow_editing_ready ? 'Local Edit: Pillow Ready' : 'Local Edit: Checking'}
          </Badge>
        </HStack>
        <HStack>
          <Button size="xs" colorScheme={mode === 'generate' ? 'purple' : 'gray'} onClick={() => setMode('generate')}>
            Generate
          </Button>
          <Button size="xs" colorScheme={mode === 'edit' ? 'teal' : 'gray'} onClick={() => setMode('edit')}>
            Edit Image
          </Button>
          <Button size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </HStack>
      </Flex>

      {caps?.note && (
        <Text fontSize="2xs" color={omniColors.textMutedDark} mb={3}>
          {caps.note}
        </Text>
      )}

      {errorText && (
        <Alert status="warning" borderRadius="md" fontSize="xs" mb={3}>
          <AlertIcon />
          {errorText}
        </Alert>
      )}

      <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
        <VStack align="stretch" spacing={2.5}>
          {mode === 'generate' ? (
            <>
              <Textarea
                size="sm"
                rows={3}
                bg={omniColors.bgNavyElevated}
                color={omniColors.textOnDark}
                placeholder="Describe the image to generate (photorealistic, digital art, educational diagram...)"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
              />
              <Input
                size="sm"
                bg={omniColors.bgNavyElevated}
                color={omniColors.textOnDark}
                placeholder="Negative prompt (optional, e.g. blurry, watermark)"
                value={negativePrompt}
                onChange={(e) => setNegativePrompt(e.target.value)}
              />
              <HStack>
                <Select size="xs" bg={omniColors.bgNavyElevated} color={omniColors.textOnDark} value={style} onChange={(e) => setStyle(e.target.value)}>
                  {(caps?.supported_styles || [{ id: 'photorealistic', label: 'Photorealistic' }]).map((s: any) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </Select>
                <Select size="xs" bg={omniColors.bgNavyElevated} color={omniColors.textOnDark} value={dimensions} onChange={(e) => setDimensions(e.target.value)}>
                  <option value="512x512">512 × 512</option>
                  <option value="768x768">768 × 768</option>
                  <option value="1024x1024">1024 × 1024</option>
                </Select>
              </HStack>
            </>
          ) : (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  const reader = new FileReader()
                  reader.onload = () => {
                    if (typeof reader.result === 'string') {
                      setSourceImage({ name: f.name, mime: f.type || 'image/png', base64: reader.result })
                    }
                  }
                  reader.readAsDataURL(f)
                }}
              />
              <HStack>
                <Button size="xs" colorScheme="cyan" variant="outline" onClick={() => fileRef.current?.click()}>
                  Upload Source Image
                </Button>
                {sourceImage && <Badge colorScheme="cyan">{sourceImage.name} (Original Preserved)</Badge>}
              </HStack>
              <HStack>
                <Select size="xs" bg={omniColors.bgNavyElevated} color={omniColors.textOnDark} value={editMode} onChange={(e) => setEditMode(e.target.value)}>
                  <option value="enhance">Enhance (Local Pillow)</option>
                  <option value="lighting_warm">Warm Lighting (Local Pillow)</option>
                  <option value="lighting_cool">Cool Lighting (Local Pillow)</option>
                  <option value="grayscale">Grayscale (Local Pillow)</option>
                  <option value="sharpen">Sharpen (Local Pillow)</option>
                  <option value="soft_blur">Soft Blur (Local Pillow)</option>
                  <option value="background_change">Background Change (Diffusion)</option>
                  <option value="style_transform">Style Transform (Diffusion)</option>
                </Select>
                <Select size="xs" maxW="100px" bg={omniColors.bgNavyElevated} color={omniColors.textOnDark} value={intensity} onChange={(e) => setIntensity(e.target.value)}>
                  <option value="0.8">0.8x</option>
                  <option value="1.25">1.25x</option>
                  <option value="1.5">1.5x</option>
                </Select>
              </HStack>
            </>
          )}

          <HStack>
            <Button
              size="sm"
              colorScheme="purple"
              isLoading={loading}
              isDisabled={mode === 'generate' ? !prompt.trim() : !sourceImage}
              onClick={handleRun}
            >
              {mode === 'generate' ? 'Generate Image' : 'Apply Edit'}
            </Button>
            {loading && (
              <Button size="sm" colorScheme="red" variant="outline" onClick={() => abortRef.current?.abort()}>
                Cancel
              </Button>
            )}
          </HStack>
        </VStack>

        <VStack align="stretch" spacing={2}>
          {loading && stageText && (
            <Text fontSize="2xs" color={omniColors.accentCyan}>
              {stageText}
            </Text>
          )}
          {resultImage ? (
            <>
              <Image src={resultImage} alt="Image Studio Output" maxH="240px" objectFit="contain" borderRadius="md" border="1px solid #334155" />
              <Button
                as="a"
                href={resultImage}
                download={`zeroai-studio-${Date.now()}.${resultMime.includes('png') ? 'png' : 'jpg'}`}
                size="xs"
                colorScheme="teal"
                variant="outline"
              >
                {resultMime.includes('png') ? 'Save / Export PNG' : 'Save / Export JPEG'}
              </Button>
            </>
          ) : (
            <Flex h="160px" align="center" justify="center" borderRadius="md" border="1px dashed #334155">
              <Text fontSize="xs" color={omniColors.textMutedDark}>
                Preview will appear here (originals are never overwritten)
              </Text>
            </Flex>
          )}
          {savedImages.length > 0 && (
            <Box>
              <Text fontSize="2xs" color={omniColors.textMutedDark} mb={1}>
                Saved in conversation ({savedImages.length}):
              </Text>
              <HStack spacing={2} overflowX="auto">
                {savedImages.slice(0, 4).map((img) => {
                  const filename = String(img.filename || img.image_ref || '').split('/').pop() || ''
                  const src = `/api/v1/ai/image-studio?type=image&conversationId=${encodeURIComponent(conversationId)}&filename=${encodeURIComponent(filename)}`
                  return (
                    <Image
                      key={filename}
                      src={src}
                      alt={img.prompt || 'Saved generated image'}
                      boxSize="52px"
                      objectFit="cover"
                      borderRadius="sm"
                      border="1px solid #334155"
                      cursor="pointer"
                      onClick={() => {
                        setResultMime(img.mime_type || 'image/jpeg')
                        setResultImage(src)
                      }}
                    />
                  )
                })}
              </HStack>
            </Box>
          )}
          {history.length > 0 && (
            <Text fontSize="2xs" color={omniColors.textMutedDark}>
              Recent Jobs: {history.slice(0, 3).map((j) => `${j.kind}:${j.status}`).join(' • ')}
            </Text>
          )}
        </VStack>
      </SimpleGrid>
    </Box>
  )
}
