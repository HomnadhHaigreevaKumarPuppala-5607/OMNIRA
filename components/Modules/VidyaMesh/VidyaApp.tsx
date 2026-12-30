import React, { useCallback, useEffect, useState } from 'react'
import {
  Alert,
  AlertIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Radio,
  RadioGroup,
  Select,
  SimpleGrid,
  Stack,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Text,
  Textarea,
  useToast,
  VStack,
} from '@chakra-ui/react'
import {
  MdAutoAwesome,
  MdBookmark,
  MdCloudDownload,
  MdQuiz,
  MdSchool,
  MdSync,
} from 'react-icons/md'
import type { OmniLang } from '@/i18n/strings'
import { omniColors } from '@/styles/omniTokens'
import { OnlineStatusBadge } from '@/components/Omni/OmniWidgets'
import type {
  VidyaEducationCategory,
  VidyaKnowledgePack,
  VidyaQuestion,
  VidyaStudyNote,
  VidyaSyllabus,
} from '@/lib/vidyaDatasetPipeline'
import {
  computeVidyaAnalytics,
  evaluateQuizSubmission,
  generateStudyPlan,
  selectQuizQuestions,
  validateStudentProfile,
  type ExamStudyPlan,
  type QuizAttemptSummary,
  type VidyaStudentProfile,
} from '@/lib/vidyaDomain'
import { runVidyaTutorQuery, type VidyaTutorMode, type VidyaTutorResponse } from '@/lib/vidyaRag'
import {
  getLatestLearningPack,
  getLatestStudyPlan,
  getStudentProfile,
  getVidyaDb,
  listBookmarks,
  listCompletedTopics,
  listPendingVidyaSyncOps,
  listPersonalNotes,
  listQuizAttempts,
  markTopicCompleted,
  markVidyaSyncOpSynced,
  saveDownloadedLearningPack,
  savePersonalNote,
  saveQuizAttempt,
  saveStudentProfile,
  saveStudyPlan,
  toggleBookmark,
  type VidyaBookmarkRecord,
  type VidyaPersonalNoteRecord,
} from '@/offline/vidyaDb'

interface VidyaAppProps {
  lang: OmniLang
}

const DEFAULT_PROFILE: VidyaStudentProfile = {
  studentId: 'student-local-1',
  displayName: 'Ananya (Sample Student)',
  educationCategory: 'school',
  boardOrUniversity: 'State Board / NCERT-Aligned Open Curriculum',
  courseOrDegree: 'Secondary School (Class 10)',
  branchOrSpecialization: 'General',
  subjects: ['Physical Science & Biology', 'Mathematics'],
  preferredLang: 'en',
  learningGoals: 'Master Class 10 Science & Practice Quizzes offline',
  examTargets: 'Annual Board Exam',
  dailyStudyMinutes: 90,
  skillLevel: 'intermediate',
  updatedAt: new Date().toISOString(),
}

export default function VidyaApp({ lang }: VidyaAppProps) {
  const toast = useToast()
  const isTe = lang === 'te'
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )

  const [pack, setPack] = useState<VidyaKnowledgePack | null>(null)
  const [profile, setProfile] = useState<VidyaStudentProfile>(DEFAULT_PROFILE)
  const [personalNotes, setPersonalNotes] = useState<VidyaPersonalNoteRecord[]>([])
  const [bookmarks, setBookmarks] = useState<VidyaBookmarkRecord[]>([])
  const [attempts, setAttempts] = useState<QuizAttemptSummary[]>([])
  const [studyPlan, setStudyPlan] = useState<ExamStudyPlan | null>(null)
  const [completedTopicIds, setCompletedTopicIds] = useState<string[]>([])
  const [pendingSyncCount, setPendingSyncCount] = useState(0)

  // AI Tutor state
  const [tutorQuery, setTutorQuery] = useState('')
  const [tutorMode, setTutorMode] = useState<VidyaTutorMode>('explain')
  const [tutorSubject, setTutorSubject] = useState('')
  const [tutorLoading, setTutorLoading] = useState(false)
  const [tutorResponse, setTutorResponse] = useState<VidyaTutorResponse | null>(null)

  // Notes & personal note form
  const [noteFilterSubject, setNoteFilterSubject] = useState('')
  const [personalNoteTitle, setPersonalNoteTitle] = useState('')
  const [personalNoteBody, setPersonalNoteBody] = useState('')

  // Quiz state
  const [quizSubject, setQuizSubject] = useState('')
  const [quizDifficulty, setQuizDifficulty] = useState<string>('')
  const [activeQuestions, setActiveQuestions] = useState<VidyaQuestion[]>([])
  const [quizAnswers, setQuizAnswers] = useState<Record<string, any>>({})
  const [currentAttemptId, setCurrentAttemptId] = useState<string>('')
  const [quizStartedAt, setQuizStartedAt] = useState<string>('')
  const [lastAttemptResult, setLastAttemptResult] = useState<QuizAttemptSummary | null>(null)
  const [aiDraftQuestion, setAiDraftQuestion] = useState<VidyaQuestion | null>(null)

  // Study planner form
  const [planSyllabusId, setPlanSyllabusId] = useState('syl-school-10-sci')
  const [planExamDate, setPlanExamDate] = useState('2026-12-31')

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const loadLocalState = useCallback(async () => {
    const db = getVidyaDb()
    const [savedProfile, savedPack, savedNotes, savedBookmarks, savedAttempts, savedPlan, doneTopics, pendingOps] =
      await Promise.all([
        getStudentProfile(db),
        getLatestLearningPack(db),
        listPersonalNotes(db),
        listBookmarks(db),
        listQuizAttempts(db),
        getLatestStudyPlan(db),
        listCompletedTopics(db),
        listPendingVidyaSyncOps(db),
      ])

    if (savedProfile) setProfile(savedProfile)
    if (savedPack) setPack(savedPack)
    setPersonalNotes(savedNotes)
    setBookmarks(savedBookmarks)
    setAttempts(savedAttempts)
    if (savedPlan) setStudyPlan(savedPlan)
    setCompletedTopicIds(doneTopics.map((t) => t.topicId))
    setPendingSyncCount(pendingOps.length)
    return savedPack
  }, [])

  const handleDownloadPack = useCallback(
    async (silent = false) => {
      try {
        const res = await fetch('/api/v1/vidya/pack')
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        if (data?.pack) {
          const db = getVidyaDb()
          await saveDownloadedLearningPack(db, data.pack)
          setPack(data.pack)
          if (!silent) {
            toast({
              title: isTe ? 'లెర్నింగ్ ప్యాక్ డౌన్‌లోడ్ అయింది' : 'Offline learning pack saved',
              description: `${data.pack.version} • SHA-256 ${data.pack.sha256.slice(0, 12)}...`,
              status: 'success',
              duration: 3000,
            })
          }
        }
      } catch (err: any) {
        if (!silent) {
          toast({
            title: isTe ? 'ప్యాక్ డౌన్‌లోడ్ విఫలమైంది' : 'Pack download failed',
            description: err?.message || 'Network unavailable',
            status: 'warning',
            duration: 3000,
          })
        }
      }
    },
    [isTe, toast],
  )

  useEffect(() => {
    loadLocalState().then((existingPack) => {
      if (!existingPack && (typeof navigator === 'undefined' || navigator.onLine)) {
        handleDownloadPack(true)
      }
    })
  }, [handleDownloadPack, loadLocalState])

  const handleAskTutor = async () => {
    if (!tutorQuery.trim()) return
    setTutorLoading(true)
    try {
      if (isOnline) {
        const res = await fetch('/api/v1/vidya/rag', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: tutorQuery,
            lang,
            studentLevel: profile.skillLevel,
            boardOrUniversity: profile.boardOrUniversity,
            course: profile.courseOrDegree,
            subject: tutorSubject || undefined,
            mode: tutorMode,
            isOnline: true,
          }),
        })
        if (res.ok) {
          const data = await res.json()
          setTutorResponse(data)
          return
        }
      }
      const localResp = await runVidyaTutorQuery({
        query: tutorQuery,
        lang,
        notes: pack?.studyNotes || [],
        syllabi: pack?.syllabi || [],
        studentLevel: profile.skillLevel,
        subject: tutorSubject || undefined,
        mode: tutorMode,
        isOnline: false,
      })
      setTutorResponse(localResp)
    } finally {
      setTutorLoading(false)
    }
  }

  const handleSaveProfile = async () => {
    const check = validateStudentProfile(profile)
    if (!check.valid) {
      toast({
        title: isTe ? 'ప్రొఫైల్ లోపం' : 'Invalid profile',
        description: check.errors.join(' '),
        status: 'error',
      })
      return
    }
    const db = getVidyaDb()
    const saved = await saveStudentProfile(db, profile)
    setProfile(saved)
    await loadLocalState()
    toast({
      title: isTe ? 'విద్యార్థి ప్రొఫైల్ సేవ్ అయింది' : 'Student profile saved locally',
      status: 'success',
      duration: 2500,
    })
  }

  const handleAddPersonalNote = async () => {
    if (!personalNoteTitle.trim() || !personalNoteBody.trim()) return
    const db = getVidyaDb()
    const now = new Date().toISOString()
    await savePersonalNote(db, {
      noteId: `pnote-${Date.now()}`,
      studentId: profile.studentId,
      syllabusId: planSyllabusId,
      topicId: 'personal',
      title: personalNoteTitle.trim(),
      content: personalNoteBody.trim(),
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    })
    setPersonalNoteTitle('')
    setPersonalNoteBody('')
    await loadLocalState()
    toast({ title: isTe ? 'నోట్ సేవ్ అయింది' : 'Personal note saved offline', status: 'success' })
  }

  const handleToggleBookmark = async (note: VidyaStudyNote) => {
    const db = getVidyaDb()
    await toggleBookmark(db, {
      itemId: note.id,
      kind: 'note',
      title: note.title,
      createdAt: new Date().toISOString(),
    })
    await loadLocalState()
  }

  const startQuiz = (retryIds?: string[]) => {
    const bank = pack?.questionBank || []
    const qs = retryIds?.length
      ? bank.filter((q) => retryIds.includes(q.id))
      : selectQuizQuestions(bank, {
          subject: quizSubject || undefined,
          difficulty: (quizDifficulty as any) || undefined,
          count: 5,
        })
    setActiveQuestions(qs)
    setQuizAnswers({})
    setCurrentAttemptId(`att-${Date.now()}`)
    setQuizStartedAt(new Date().toISOString())
    setLastAttemptResult(null)
  }

  const submitQuiz = async () => {
    if (!activeQuestions.length || !currentAttemptId) return
    try {
      const summary = evaluateQuizSubmission({
        attemptId: currentAttemptId,
        studentId: profile.studentId,
        syllabusId: planSyllabusId,
        mode: 'topic_quiz',
        questions: activeQuestions,
        answers: quizAnswers,
        startedAt: quizStartedAt,
        completedAttemptIds: attempts.map((a) => a.attemptId),
      })
      const db = getVidyaDb()
      await saveQuizAttempt(db, summary)
      setLastAttemptResult(summary)
      setCurrentAttemptId('')
      await loadLocalState()
      toast({
        title: `${isTe ? 'క్విజ్ ఫలితం' : 'Quiz Score'}: ${summary.correctCount}/${summary.totalQuestions} (${summary.accuracyPct}%)`,
        status: 'info',
      })
    } catch (err: any) {
      toast({ title: 'Quiz submission error', description: err?.message, status: 'error' })
    }
  }

  const handleGenerateAiDraft = async () => {
    try {
      const res = await fetch('/api/v1/vidya/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subject: quizSubject || 'Physical Science & Biology',
          lang,
          isOnline,
        }),
      })
      const data = await res.json()
      if (data?.draft) setAiDraftQuestion(data.draft)
    } catch (err: any) {
      toast({ title: 'Draft generation failed', description: err?.message, status: 'error' })
    }
  }

  const handleCreateStudyPlan = async () => {
    const syl = pack?.syllabi.find((s) => s.id === planSyllabusId) || pack?.syllabi[0]
    if (!syl) return
    const plan = generateStudyPlan({
      planId: `plan-${Date.now()}`,
      studentId: profile.studentId,
      syllabus: syl,
      examDate: planExamDate,
      dailyStudyMinutes: profile.dailyStudyMinutes,
      completedTopicIds,
    })
    const db = getVidyaDb()
    await saveStudyPlan(db, plan)
    setStudyPlan(plan)
    await loadLocalState()
    toast({ title: isTe ? 'స్టడీ ప్లాన్ సిద్ధం' : 'Study plan generated offline', status: 'success' })
  }

  const handleCompleteTopic = async (topicId: string, syllabusId: string) => {
    const db = getVidyaDb()
    await markTopicCompleted(db, {
      topicId,
      syllabusId,
      completedAt: new Date().toISOString(),
      minutesSpent: 30,
    })
    await loadLocalState()
  }

  const handleSyncQueue = async () => {
    if (!isOnline) {
      toast({ title: isTe ? 'ఆఫ్‌లైన్‌లో ఉన్నారు' : 'Offline — queued safely locally', status: 'warning' })
      return
    }
    const db = getVidyaDb()
    const ops = await listPendingVidyaSyncOps(db)
    if (!ops.length) {
      toast({ title: isTe ? 'అన్నీ సింక్ అయ్యాయి' : 'Nothing pending to sync', status: 'info' })
      return
    }
    const res = await fetch('/api/v1/vidya/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ operations: ops }),
    })
    if (res.ok) {
      for (const op of ops) {
        await markVidyaSyncOpSynced(db, op.opId)
      }
      await loadLocalState()
      toast({ title: `Synced ${ops.length} operation(s)`, status: 'success' })
    }
  }

  const totalTopicsCount =
    pack?.syllabi.reduce(
      (acc, s) => acc + s.units.reduce((uAcc, u) => uAcc + u.chapters.reduce((cAcc, c) => cAcc + c.topics.length, 0), 0),
      0,
    ) || 0

  const analytics = computeVidyaAnalytics({
    attempts,
    completedTopicIds,
    totalTopicsCount,
    studyMinutesTotal: completedTopicIds.length * 30 + attempts.length * 10,
    studyStreakDays: attempts.length > 0 || completedTopicIds.length > 0 ? 1 : 0,
  })

  const filteredNotes = (pack?.studyNotes || []).filter(
    (n) => !noteFilterSubject || n.subject === noteFilterSubject,
  )
  const bookmarkedIds = new Set(bookmarks.map((b) => b.itemId))

  return (
    <Box maxW="1200px" mx="auto" px={{ base: 4, md: 8 }} py={8}>
      <Flex
        direction={{ base: 'column', md: 'row' }}
        justify="space-between"
        align={{ base: 'flex-start', md: 'center' }}
        mb={6}
        gap={4}
      >
        <VStack align="flex-start" spacing={1}>
          <HStack spacing={2}>
            <MdSchool size={28} color={omniColors.accentBlue} />
            <Heading size="lg" color={omniColors.textOnDark}>
              {isTe ? 'విద్యామెష్ (VidyaMesh)' : 'VidyaMesh — Student Exam & Skill Tutor'}
            </Heading>
          </HStack>
          <Text color={omniColors.textMutedDark} fontSize="sm">
            {isTe
              ? 'ఆఫ్‌లైన్ సిలబస్ నోట్స్, ప్రాక్టీస్ క్విజ్‌లు, స్టడీ ప్లానర్ & Nemotron AI ట్యూటర్'
              : 'Offline-first syllabus notes, 6-type practice quizzes, exam planner, skill paths & Nemotron AI tutor'}
          </Text>
        </VStack>

        <HStack spacing={3} flexWrap="wrap">
          <OnlineStatusBadge isOnline={isOnline} lang={lang} />
          <Badge colorScheme={pack ? 'teal' : 'gray'} px={2.5} py={1} borderRadius="md">
            {pack ? `Pack v${pack.version}` : 'No Offline Pack'}
          </Badge>
          <Button
            size="sm"
            leftIcon={<MdCloudDownload />}
            colorScheme="blue"
            variant="outline"
            onClick={() => handleDownloadPack(false)}
          >
            {isTe ? 'ప్యాక్ డౌన్‌లోడ్' : 'Download Pack'}
          </Button>
          <Button
            size="sm"
            leftIcon={<MdSync />}
            colorScheme="teal"
            onClick={handleSyncQueue}
          >
            {isTe ? `సింక్ (${pendingSyncCount})` : `Sync (${pendingSyncCount})`}
          </Button>
        </HStack>
      </Flex>

      <Tabs variant="enclosed" colorScheme="blue" isLazy>
        <TabList overflowX="auto" borderColor={omniColors.bgNavyBorder}>
          <Tab color={omniColors.textOnDark}>{isTe ? 'AI ట్యూటర్' : 'AI Tutor'}</Tab>
          <Tab color={omniColors.textOnDark}>{isTe ? 'సిలబస్ & నోట్స్' : 'Syllabus & Notes'}</Tab>
          <Tab color={omniColors.textOnDark}>{isTe ? 'ప్రాక్టీస్ క్విజ్' : 'Practice Quiz'}</Tab>
          <Tab color={omniColors.textOnDark}>{isTe ? 'ప్లానర్ & ప్రగతి' : 'Planner & Analytics'}</Tab>
          <Tab color={omniColors.textOnDark}>{isTe ? 'స్కిల్ సెంటర్' : 'Skill Center'}</Tab>
          <Tab color={omniColors.textOnDark}>{isTe ? 'ప్రొఫైల్' : 'Profile'}</Tab>
        </TabList>

        <TabPanels bg={omniColors.bgNavyElevated} borderRadius="0 0 12px 12px" p={{ base: 4, md: 6 }}>
          {/* TAB 1: AI TUTOR */}
          <TabPanel px={0}>
            <VStack align="stretch" spacing={4}>
              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <FormControl>
                  <FormLabel color={omniColors.textOnDark} fontSize="sm">
                    {isTe ? 'వివరణ మోడ్' : 'Tutor Mode'}
                  </FormLabel>
                  <Select
                    bg={omniColors.bgNavy}
                    color={omniColors.textOnDark}
                    value={tutorMode}
                    onChange={(e) => setTutorMode(e.target.value as VidyaTutorMode)}
                  >
                    <option value="explain">Concept Explanation</option>
                    <option value="step_by_step">Step-by-Step Problem Solving</option>
                    <option value="short_notes">Short Revision Notes</option>
                    <option value="exam_answer">Long-Form Exam Answer</option>
                    <option value="doubt">Doubt Clarification</option>
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel color={omniColors.textOnDark} fontSize="sm">
                    {isTe ? 'సబ్జెక్ట్ (ఐచ్ఛికం)' : 'Subject Filter (Optional)'}
                  </FormLabel>
                  <Select
                    bg={omniColors.bgNavy}
                    color={omniColors.textOnDark}
                    value={tutorSubject}
                    onChange={(e) => setTutorSubject(e.target.value)}
                  >
                    <option value="">All Subjects</option>
                    {Array.from(new Set((pack?.syllabi || []).map((s) => s.subject))).map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </Select>
                </FormControl>
              </SimpleGrid>

              <FormControl>
                <FormLabel color={omniColors.textOnDark} fontSize="sm">
                  {isTe ? 'మీ సందేహం లేదా టాపిక్ అడగండి' : 'Ask a question or request a topic explanation'}
                </FormLabel>
                <Textarea
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  placeholder={
                    isTe
                      ? 'ఉదా: ఓం నియమం మరియు సమాంతర నిరోధాలను వివరించండి'
                      : "e.g., Explain Ohm's law and parallel resistors step by step"
                  }
                  value={tutorQuery}
                  onChange={(e) => setTutorQuery(e.target.value)}
                />
              </FormControl>

              <Button
                leftIcon={<MdAutoAwesome />}
                colorScheme="blue"
                alignSelf="flex-start"
                isLoading={tutorLoading}
                onClick={handleAskTutor}
              >
                {isTe ? 'ట్యూటర్ సమాధానం పొందండి' : 'Ask VidyaMesh Tutor'}
              </Button>

              {tutorResponse && (
                <Box
                  bg={omniColors.bgNavy}
                  border="1px solid"
                  borderColor={omniColors.bgNavyBorder}
                  borderRadius="lg"
                  p={4}
                >
                  <HStack mb={2} spacing={2} flexWrap="wrap">
                    <Badge colorScheme={tutorResponse.aiStatus === 'nemotron_live' ? 'green' : 'yellow'}>
                      {tutorResponse.aiStatus}
                    </Badge>
                    <Badge colorScheme={tutorResponse.verifiedSyllabusContextUsed ? 'teal' : 'gray'}>
                      {tutorResponse.verifiedSyllabusContextUsed
                        ? 'Verified Syllabus Context Used'
                        : 'General Educational Guidance'}
                    </Badge>
                    <Badge colorScheme="blue">Confidence: {tutorResponse.confidence}</Badge>
                  </HStack>
                  <Text color={omniColors.textOnDark} whiteSpace="pre-wrap" fontSize="sm" mb={3}>
                    {tutorResponse.answer}
                  </Text>
                  {tutorResponse.citations.length > 0 && (
                    <Box mb={2}>
                      <Text fontSize="xs" fontWeight="bold" color={omniColors.textMutedDark}>
                        Citations:
                      </Text>
                      {tutorResponse.citations.map((c) => (
                        <Text key={c.noteId} fontSize="xs" color={omniColors.accentTeal}>
                          • {c.title} ({c.source}, v{c.version})
                        </Text>
                      ))}
                    </Box>
                  )}
                  <Text fontSize="xs" color={omniColors.textMutedDark}>
                    {tutorResponse.disclaimer}
                  </Text>
                </Box>
              )}
            </VStack>
          </TabPanel>

          {/* TAB 2: SYLLABUS & NOTES */}
          <TabPanel px={0}>
            <VStack align="stretch" spacing={5}>
              <HStack justify="space-between" flexWrap="wrap" gap={2}>
                <Heading size="sm" color={omniColors.textOnDark}>
                  {isTe ? 'ఆమోదించబడిన స్టడీ నోట్స్' : 'Reviewed Study Notes & Formula Sheets'}
                </Heading>
                <Select
                  maxW="280px"
                  size="sm"
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={noteFilterSubject}
                  onChange={(e) => setNoteFilterSubject(e.target.value)}
                >
                  <option value="">All Subjects</option>
                  {Array.from(new Set((pack?.studyNotes || []).map((n) => n.subject))).map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </Select>
              </HStack>

              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                {filteredNotes.map((n) => (
                  <Box
                    key={n.id}
                    bg={omniColors.bgNavy}
                    border="1px solid"
                    borderColor={omniColors.bgNavyBorder}
                    borderRadius="lg"
                    p={4}
                  >
                    <HStack justify="space-between" mb={1}>
                      <Badge colorScheme="teal">{n.noteType}</Badge>
                      <Button
                        size="xs"
                        leftIcon={<MdBookmark />}
                        variant={bookmarkedIds.has(n.id) ? 'solid' : 'outline'}
                        colorScheme="yellow"
                        onClick={() => handleToggleBookmark(n)}
                      >
                        {bookmarkedIds.has(n.id) ? 'Bookmarked' : 'Bookmark'}
                      </Button>
                    </HStack>
                    <Heading size="xs" color={omniColors.textOnDark} mb={1}>
                      {n.title}
                    </Heading>
                    <Text fontSize="xs" color={omniColors.accentTeal} mb={2}>
                      {n.subject} • {n.topicTitle}
                    </Text>
                    <Text fontSize="sm" color={omniColors.textMutedDark} mb={2}>
                      {n.content}
                    </Text>
                    <Text fontSize="xs" color="gray.500">
                      Source: {n.source} • v{n.version} ({n.lastUpdatedDate})
                    </Text>
                  </Box>
                ))}
              </SimpleGrid>

              <Divider borderColor={omniColors.bgNavyBorder} />

              <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                <Heading size="xs" color={omniColors.textOnDark} mb={3}>
                  {isTe ? 'వ్యక్తిగత నోట్ జోడించండి (ఆఫ్‌లైన్)' : 'Add Personal Study Note (Saved Offline)'}
                </Heading>
                <VStack align="stretch" spacing={2}>
                  <Input
                    size="sm"
                    placeholder="Note title"
                    color={omniColors.textOnDark}
                    value={personalNoteTitle}
                    onChange={(e) => setPersonalNoteTitle(e.target.value)}
                  />
                  <Textarea
                    size="sm"
                    placeholder="Key formulas, summary, or reminder..."
                    color={omniColors.textOnDark}
                    value={personalNoteBody}
                    onChange={(e) => setPersonalNoteBody(e.target.value)}
                  />
                  <Button size="sm" colorScheme="teal" alignSelf="flex-start" onClick={handleAddPersonalNote}>
                    Save Personal Note
                  </Button>
                </VStack>
                {personalNotes.length > 0 && (
                  <VStack align="stretch" mt={4} spacing={2}>
                    {personalNotes.map((pn) => (
                      <Box key={pn.noteId} p={2.5} bg={omniColors.bgNavyElevated} borderRadius="md">
                        <Text fontSize="xs" fontWeight="bold" color={omniColors.textOnDark}>
                          {pn.title}
                        </Text>
                        <Text fontSize="xs" color={omniColors.textMutedDark}>
                          {pn.content}
                        </Text>
                      </Box>
                    ))}
                  </VStack>
                )}
              </Box>
            </VStack>
          </TabPanel>

          {/* TAB 3: PRACTICE QUIZ */}
          <TabPanel px={0}>
            <VStack align="stretch" spacing={4}>
              <HStack spacing={3} flexWrap="wrap">
                <Select
                  maxW="260px"
                  size="sm"
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={quizSubject}
                  onChange={(e) => setQuizSubject(e.target.value)}
                >
                  <option value="">All Subjects</option>
                  {Array.from(new Set((pack?.questionBank || []).map((q) => q.subject))).map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </Select>
                <Select
                  maxW="180px"
                  size="sm"
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={quizDifficulty}
                  onChange={(e) => setQuizDifficulty(e.target.value)}
                >
                  <option value="">All Difficulties</option>
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </Select>
                <Button size="sm" leftIcon={<MdQuiz />} colorScheme="blue" onClick={() => startQuiz()}>
                  {isTe ? 'క్విజ్ ప్రారంభించు' : 'Start Practice Quiz'}
                </Button>
                <Button size="sm" variant="outline" colorScheme="purple" onClick={handleGenerateAiDraft}>
                  Generate AI Draft Question
                </Button>
              </HStack>

              {aiDraftQuestion && (
                <Alert status="info" borderRadius="md" color="gray.900">
                  <AlertIcon />
                  <Box>
                    <Text fontWeight="bold" fontSize="xs">
                      AI-Generated Draft (validationStatus: {aiDraftQuestion.validationStatus} — Not Auto-Published)
                    </Text>
                    <Text fontSize="sm">{aiDraftQuestion.prompt}</Text>
                    <Text fontSize="xs">Answer: {String(aiDraftQuestion.correctAnswer)}</Text>
                  </Box>
                </Alert>
              )}

              {activeQuestions.map((q, idx) => (
                <Box
                  key={q.id}
                  bg={omniColors.bgNavy}
                  border="1px solid"
                  borderColor={omniColors.bgNavyBorder}
                  borderRadius="lg"
                  p={4}
                >
                  <HStack mb={2} spacing={2}>
                    <Badge colorScheme="blue">Q{idx + 1}</Badge>
                    <Badge colorScheme="teal">{q.type}</Badge>
                    <Badge colorScheme="gray">{q.difficulty}</Badge>
                  </HStack>
                  <Text color={omniColors.textOnDark} fontWeight="medium" mb={3}>
                    {q.prompt}
                  </Text>

                  {(q.type === 'mcq' || q.type === 'true_false') && q.options && (
                    <RadioGroup
                      value={String(quizAnswers[q.id] || '')}
                      onChange={(val) => setQuizAnswers((prev) => ({ ...prev, [q.id]: val }))}
                    >
                      <Stack spacing={2}>
                        {q.options.map((opt) => (
                          <Radio key={opt} value={opt} colorScheme="blue">
                            <Text color={omniColors.textMutedDark} fontSize="sm">
                              {opt}
                            </Text>
                          </Radio>
                        ))}
                      </Stack>
                    </RadioGroup>
                  )}

                  {q.type === 'multi_select' && q.options && (
                    <Stack spacing={2}>
                      {q.options.map((opt) => {
                        const selected: string[] = Array.isArray(quizAnswers[q.id])
                          ? quizAnswers[q.id]
                          : []
                        const checked = selected.includes(opt)
                        return (
                          <Checkbox
                            key={opt}
                            isChecked={checked}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...selected, opt]
                                : selected.filter((x) => x !== opt)
                              setQuizAnswers((prev) => ({ ...prev, [q.id]: next }))
                            }}
                          >
                            <Text color={omniColors.textMutedDark} fontSize="sm">
                              {opt}
                            </Text>
                          </Checkbox>
                        )
                      })}
                    </Stack>
                  )}

                  {(q.type === 'fill_blank' || q.type === 'short_answer' || q.type === 'numerical') && (
                    <Input
                      size="sm"
                      bg={omniColors.bgNavyElevated}
                      color={omniColors.textOnDark}
                      placeholder={q.type === 'numerical' ? 'Enter numeric answer' : 'Type your answer'}
                      value={String(quizAnswers[q.id] ?? '')}
                      onChange={(e) => setQuizAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    />
                  )}
                </Box>
              ))}

              {activeQuestions.length > 0 && !lastAttemptResult && (
                <Button colorScheme="teal" alignSelf="flex-start" onClick={submitQuiz}>
                  {isTe ? 'సమాధానాలు సమర్పించు' : 'Submit Quiz Answers'}
                </Button>
              )}

              {lastAttemptResult && (
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg" border="1px solid" borderColor="teal.500">
                  <Heading size="sm" color={omniColors.textOnDark} mb={2}>
                    Result: {lastAttemptResult.correctCount} / {lastAttemptResult.totalQuestions} ({lastAttemptResult.accuracyPct}%)
                  </Heading>
                  <VStack align="stretch" spacing={2} mb={3}>
                    {lastAttemptResult.results.map((r) => (
                      <Box key={r.questionId} p={2} bg={omniColors.bgNavyElevated} borderRadius="md">
                        <HStack>
                          <Badge colorScheme={r.isCorrect ? 'green' : 'red'}>
                            {r.isCorrect ? 'Correct' : 'Incorrect'}
                          </Badge>
                          <Text fontSize="xs" color={omniColors.textOnDark}>
                            Expected: {Array.isArray(r.correctAnswer) ? r.correctAnswer.join(', ') : String(r.correctAnswer)}
                          </Text>
                        </HStack>
                        <Text fontSize="xs" color={omniColors.textMutedDark} mt={1}>
                          {r.explanation}
                        </Text>
                      </Box>
                    ))}
                  </VStack>
                  {lastAttemptResult.incorrectQuestionIds.length > 0 && (
                    <Button
                      size="sm"
                      colorScheme="orange"
                      onClick={() => startQuiz(lastAttemptResult.incorrectQuestionIds)}
                    >
                      Retry Incorrect Questions ({lastAttemptResult.incorrectQuestionIds.length})
                    </Button>
                  )}
                </Box>
              )}
            </VStack>
          </TabPanel>

          {/* TAB 4: PLANNER & ANALYTICS */}
          <TabPanel px={0}>
            <VStack align="stretch" spacing={5}>
              <SimpleGrid columns={{ base: 2, md: 4 }} spacing={4}>
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                  <Text fontSize="xs" color={omniColors.textMutedDark}>Topics Completed</Text>
                  <Heading size="md" color={omniColors.textOnDark}>
                    {analytics.topicsCompleted}/{analytics.totalTopics} ({analytics.completionPct}%)
                  </Heading>
                </Box>
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                  <Text fontSize="xs" color={omniColors.textMutedDark}>Quiz Attempts</Text>
                  <Heading size="md" color={omniColors.textOnDark}>{analytics.quizAttemptsCount}</Heading>
                </Box>
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                  <Text fontSize="xs" color={omniColors.textMutedDark}>Average Score</Text>
                  <Heading size="md" color={omniColors.accentTeal}>{analytics.averageScorePct}%</Heading>
                </Box>
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                  <Text fontSize="xs" color={omniColors.textMutedDark}>Study Streak</Text>
                  <Heading size="md" color={omniColors.textOnDark}>{analytics.studyStreakDays} day(s)</Heading>
                </Box>
              </SimpleGrid>

              <HStack spacing={3} flexWrap="wrap">
                <Select
                  maxW="300px"
                  size="sm"
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={planSyllabusId}
                  onChange={(e) => setPlanSyllabusId(e.target.value)}
                >
                  {(pack?.syllabi || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.course} — {s.subject}
                    </option>
                  ))}
                </Select>
                <Input
                  maxW="180px"
                  size="sm"
                  type="date"
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={planExamDate}
                  onChange={(e) => setPlanExamDate(e.target.value)}
                />
                <Button size="sm" colorScheme="blue" onClick={handleCreateStudyPlan}>
                  Generate Exam Study Plan
                </Button>
              </HStack>

              {studyPlan && (
                <Box bg={omniColors.bgNavy} p={4} borderRadius="lg">
                  <Heading size="xs" color={omniColors.textOnDark} mb={2}>
                    {studyPlan.subject} • Exam: {studyPlan.examDate} ({studyPlan.daysRemaining} days left)
                  </Heading>
                  <VStack align="stretch" spacing={2}>
                    {studyPlan.items.map((item) => {
                      const done = completedTopicIds.includes(item.topicId)
                      return (
                        <HStack key={item.planItemId} justify="space-between" p={2} bg={omniColors.bgNavyElevated} borderRadius="md">
                          <Box>
                            <Text fontSize="sm" color={omniColors.textOnDark}>
                              Day {item.dayNumber} ({item.scheduledDate}): {item.topicTitle}
                            </Text>
                            <Text fontSize="xs" color={omniColors.textMutedDark}>
                              {item.taskType} • {item.allocatedMinutes} mins
                            </Text>
                          </Box>
                          {item.topicId !== 'all-topics' && (
                            <Button
                              size="xs"
                              colorScheme={done ? 'green' : 'teal'}
                              isDisabled={done}
                              onClick={() => handleCompleteTopic(item.topicId, item.syllabusId)}
                            >
                              {done ? 'Completed' : 'Mark Done'}
                            </Button>
                          )}
                        </HStack>
                      )
                    })}
                  </VStack>
                  <Text fontSize="xs" color={omniColors.textMutedDark} mt={3}>
                    {studyPlan.disclaimer}
                  </Text>
                </Box>
              )}
            </VStack>
          </TabPanel>

          {/* TAB 5: SKILL CENTER */}
          <TabPanel px={0}>
            <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
              {(pack?.skillPaths || []).map((sp) => (
                <Box
                  key={sp.id}
                  bg={omniColors.bgNavy}
                  border="1px solid"
                  borderColor={omniColors.bgNavyBorder}
                  borderRadius="lg"
                  p={4}
                >
                  <HStack mb={2}>
                    <Badge colorScheme="purple">{sp.category}</Badge>
                    <Badge colorScheme="teal">{sp.level}</Badge>
                  </HStack>
                  <Heading size="sm" color={omniColors.textOnDark} mb={1}>
                    {isTe ? sp.titleTe : sp.title}
                  </Heading>
                  <Text fontSize="sm" color={omniColors.textMutedDark} mb={3}>
                    {sp.description}
                  </Text>
                  <VStack align="stretch" spacing={2}>
                    {sp.modules.map((m) => (
                      <Box key={m.moduleId} p={2.5} bg={omniColors.bgNavyElevated} borderRadius="md">
                        <Text fontSize="xs" fontWeight="bold" color={omniColors.textOnDark}>
                          {m.title}
                        </Text>
                        <Text fontSize="xs" color={omniColors.textMutedDark}>
                          Exercises: {m.exercises.join(' • ')}
                        </Text>
                        <Text fontSize="xs" color={omniColors.accentTeal}>
                          Mini-Project: {m.miniProject}
                        </Text>
                      </Box>
                    ))}
                  </VStack>
                </Box>
              ))}
            </SimpleGrid>
          </TabPanel>

          {/* TAB 6: STUDENT PROFILE */}
          <TabPanel px={0}>
            <VStack align="stretch" spacing={4} maxW="640px">
              <FormControl>
                <FormLabel color={omniColors.textOnDark} fontSize="sm">Display Name</FormLabel>
                <Input
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={profile.displayName}
                  onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
                />
              </FormControl>
              <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
                <FormControl>
                  <FormLabel color={omniColors.textOnDark} fontSize="sm">Education Category</FormLabel>
                  <Select
                    bg={omniColors.bgNavy}
                    color={omniColors.textOnDark}
                    value={profile.educationCategory}
                    onChange={(e) =>
                      setProfile({ ...profile, educationCategory: e.target.value as VidyaEducationCategory })
                    }
                  >
                    <option value="school">School Education</option>
                    <option value="intermediate">Intermediate (+2)</option>
                    <option value="undergraduate">Undergraduate</option>
                    <option value="competitive">Competitive Exams</option>
                    <option value="skill">Technical & Professional Skills</option>
                  </Select>
                </FormControl>
                <FormControl>
                  <FormLabel color={omniColors.textOnDark} fontSize="sm">Daily Study Time (minutes)</FormLabel>
                  <Input
                    type="number"
                    bg={omniColors.bgNavy}
                    color={omniColors.textOnDark}
                    value={profile.dailyStudyMinutes}
                    onChange={(e) =>
                      setProfile({ ...profile, dailyStudyMinutes: Number(e.target.value) || 60 })
                    }
                  />
                </FormControl>
              </SimpleGrid>
              <FormControl>
                <FormLabel color={omniColors.textOnDark} fontSize="sm">Board / University</FormLabel>
                <Input
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={profile.boardOrUniversity}
                  onChange={(e) => setProfile({ ...profile, boardOrUniversity: e.target.value })}
                />
              </FormControl>
              <FormControl>
                <FormLabel color={omniColors.textOnDark} fontSize="sm">Course / Class</FormLabel>
                <Input
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={profile.courseOrDegree}
                  onChange={(e) => setProfile({ ...profile, courseOrDegree: e.target.value })}
                />
              </FormControl>
              <FormControl>
                <FormLabel color={omniColors.textOnDark} fontSize="sm">Exam Targets</FormLabel>
                <Input
                  bg={omniColors.bgNavy}
                  color={omniColors.textOnDark}
                  value={profile.examTargets}
                  onChange={(e) => setProfile({ ...profile, examTargets: e.target.value })}
                />
              </FormControl>
              <Button colorScheme="teal" alignSelf="flex-start" onClick={handleSaveProfile}>
                {isTe ? 'ప్రొఫైల్ సేవ్ చేయి' : 'Save Student Profile Offline'}
              </Button>
            </VStack>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </Box>
  )
}
