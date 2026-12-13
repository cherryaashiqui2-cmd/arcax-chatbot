// Learning Centre (students) and Work tools (everyone else): each tool is a short form whose answers
// become a precise request to the AI. The AI already has the user's profile, so forms ask only task details.
import type { Category, Profile } from '../shared/profile'

export interface Field { name: string; label: string; placeholder?: string; long?: boolean; required?: boolean; options?: string[] }
export interface Tool {
  id: string; icon: string; title: string; desc: string
  for: 'student' | 'work' | 'all'
  mode?: 'tutor' // opens in the Live Tutor
  fields: Field[]
  prompt: (v: Record<string, string>, p: Profile | null) => string
}

const subject: Field = { name: 'subject', label: 'Subject', placeholder: 'e.g. Science', required: true }
const chapter: Field = { name: 'chapter', label: 'Chapter / topic', placeholder: 'e.g. Light: reflection and refraction', required: true }
const level = (p: Profile | null) => [p?.grade, p?.board && `${p.board} board`].filter(Boolean).join(', ')
const forLevel = (p: Profile | null) => (level(p) ? ` for ${level(p)}` : '')
const extra = (v: Record<string, string>) => (v.notes ? `\nAlso: ${v.notes}` : '')

export const TOOLS: Tool[] = [
  // Students
  { id: 'learn', icon: '🧑‍🏫', title: 'Learn a chapter', desc: 'Live Tutor teaches it one concept at a time', for: 'student', mode: 'tutor',
    fields: [subject, chapter],
    prompt: (v, p) => `Teach me the chapter "${v.chapter}" (${v.subject})${forLevel(p)} step by step, starting with the plan.` },
  { id: 'notes', icon: '📒', title: 'Chapter notes', desc: 'Clear, exam-ready notes', for: 'student',
    fields: [subject, chapter, { name: 'notes', label: 'Anything specific? (optional)', placeholder: 'e.g. short notes, include diagrams' }],
    prompt: (v, p) => `Make complete, exam-ready chapter notes on "${v.chapter}" (${v.subject})${forLevel(p)}: key definitions, concepts, formulas, diagrams as a flowchart where useful, and a quick recap.${extra(v)}` },
  { id: 'important', icon: '⭐', title: 'Important questions', desc: 'Likely exam questions with answers', for: 'student',
    fields: [subject, chapter],
    prompt: (v, p) => `List the most important exam questions for "${v.chapter}" (${v.subject})${forLevel(p)}: group them as 1-mark, 3-mark and 5-mark questions, each with a model answer. Mark the most frequently asked ones with ⭐.` },
  { id: 'mcq', icon: '🧠', title: 'MCQ quiz', desc: 'Interactive quiz, scored to Progress', for: 'all',
    fields: [subject, chapter, { name: 'count', label: 'Questions', options: ['5', '10', '15'] }, { name: 'difficulty', label: 'Difficulty', options: ['Mixed', 'Easy', 'Medium', 'Hard'] }],
    prompt: (v, p) => `Create a ${v.count || 5}-question MCQ quiz (difficulty: ${v.difficulty || 'Mixed'}) on "${v.chapter}" (${v.subject})${forLevel(p)} as a quiz block with subject "${v.subject}" and topic "${v.chapter}".` },
  { id: 'flash', icon: '🃏', title: 'Flashcards', desc: 'Flip cards for quick revision', for: 'all',
    fields: [subject, chapter],
    prompt: (v, p) => `Make 10 flashcards for "${v.chapter}" (${v.subject})${forLevel(p)} as a flashcards block, covering the key terms, definitions and formulas.` },
  { id: 'formula', icon: '📐', title: 'Formula sheet', desc: 'Every formula on one page', for: 'student',
    fields: [subject, { ...chapter, label: 'Chapter / topic (or "all")' }],
    prompt: (v, p) => `Make a formula sheet for "${v.chapter}" (${v.subject})${forLevel(p)}: a table of every formula with what each symbol means, units, and a one-line tip on when to use it. Add common mistakes at the end.` },
  { id: 'exam', icon: '📝', title: 'Mock exam', desc: 'Timed-style test with a final score', for: 'student',
    fields: [subject, { ...chapter, label: 'Chapters / topics' }],
    prompt: (v, p) => `Create a 10-question mock exam on "${v.chapter}" (${v.subject})${forLevel(p)} as a quiz block with "exam": true, subject "${v.subject}" and topic "${v.chapter}", mixing easy, medium and hard questions like a real exam paper.` },
  { id: 'revise', icon: '🔁', title: 'Revise a chapter', desc: 'Fast revision + a quick check', for: 'student', mode: 'tutor',
    fields: [subject, chapter],
    prompt: (v, p) => `Help me revise "${v.chapter}" (${v.subject})${forLevel(p)} quickly: one board per key idea, then test me.` },
  { id: 'schedule', icon: '🗓️', title: 'Study schedule', desc: 'A day-by-day plan to your exam', for: 'student',
    fields: [{ name: 'exam', label: 'Exam / goal and date', placeholder: 'e.g. Board exams on 1 March', required: true },
      { name: 'subjects', label: 'Subjects to cover', placeholder: 'e.g. Maths, Science, English', required: true },
      { name: 'hours', label: 'Hours per day', options: ['1', '2', '3', '4', '5', '6+'] }, { name: 'notes', label: 'Weak subjects or other notes (optional)' }],
    prompt: (v, p) => `Make me a realistic study schedule${forLevel(p)} for: ${v.exam}. Subjects: ${v.subjects}. I can study ${v.hours || 2} hours a day. Today is ${new Date().toDateString()}. Give a week-by-week overview, then a table for the first week day by day, with revision and mock-test days and breaks.${extra(v)}` },
  // Work
  { id: 'write', icon: '✉️', title: 'Write a message', desc: 'Emails, posts, proposals, replies', for: 'work',
    fields: [{ name: 'what', label: 'What do you need?', placeholder: 'e.g. Email asking a client for overdue payment', required: true, long: true },
      { name: 'tone', label: 'Tone', options: ['Professional', 'Friendly', 'Formal', 'Persuasive', 'Apologetic'] }, { name: 'notes', label: 'Key details (optional)', long: true }],
    prompt: v => `Write this for me in a ${(v.tone || 'professional').toLowerCase()} tone: ${v.what}.${extra(v)} Give the ready-to-send text first, then a shorter alternative.` },
  { id: 'report', icon: '📄', title: 'Report / document', desc: 'Structure, draft or improve a document', for: 'work',
    fields: [{ name: 'what', label: 'Document type and topic', placeholder: 'e.g. Monthly sales report for the team', required: true },
      { name: 'notes', label: 'Facts, figures or draft to use (optional)', long: true }],
    prompt: v => `Help me create a ${v.what}. Give a clear structure with headings, then draft it. Use only the facts I give and mark [placeholders] for anything missing.${extra(v)}` },
  { id: 'research', icon: '🔎', title: 'Research & organise', desc: 'Turn a topic or notes into clear insight', for: 'work',
    fields: [{ name: 'what', label: 'Topic or question', required: true, placeholder: 'e.g. Best CRM options for a 10-person team' }, { name: 'notes', label: 'Your notes to organise (optional)', long: true }],
    prompt: v => `Research and organise: ${v.what}. Give a summary, key points, a comparison table where useful, pros and cons, and a recommendation. Say which facts I should verify because they may be out of date.${extra(v)}` },
  { id: 'plan', icon: '📊', title: 'Project plan', desc: 'Phases, tasks, timeline, risks', for: 'work',
    fields: [{ name: 'what', label: 'Project and goal', required: true, placeholder: 'e.g. Launch our new website' },
      { name: 'deadline', label: 'Deadline / duration', placeholder: 'e.g. 6 weeks' }, { name: 'notes', label: 'Team, budget or constraints (optional)', long: true }],
    prompt: v => `Make a project plan for: ${v.what}. Timeline: ${v.deadline || 'suggest one'}. Include phases, a task table (task, owner role, duration, priority), milestones, risks with mitigations, and a flowchart of the phases.${extra(v)}` },
  { id: 'brainstorm', icon: '💡', title: 'Business brainstorm', desc: 'Ideas, strategy, growth', for: 'work',
    fields: [{ name: 'what', label: 'What do you want ideas for?', required: true, placeholder: 'e.g. Getting more customers for my bakery' }, { name: 'notes', label: 'Budget or limits (optional)' }],
    prompt: v => `Brainstorm with me: ${v.what}. Give 8-10 varied ideas grouped by cost and effort (quick wins first), then pick the top 3 and give first steps for each.${extra(v)}` },
  { id: 'tasks', icon: '✅', title: 'Organise my tasks', desc: 'Prioritise and schedule a to-do list', for: 'work',
    fields: [{ name: 'what', label: 'Your tasks (one per line)', required: true, long: true }, { name: 'notes', label: 'Time available / deadlines (optional)' }],
    prompt: v => `Organise these tasks for me using an urgent/important matrix, then give a prioritised schedule for today and this week as a table, with time estimates:\n${v.what}${extra(v)}` },
  { id: 'meeting', icon: '🗒️', title: 'Summarise notes', desc: 'Meeting notes → actions', for: 'work',
    fields: [{ name: 'what', label: 'Paste notes or text', required: true, long: true }],
    prompt: v => `Summarise this into: key points, decisions, action items (owner, deadline) and open questions:\n${v.what}` },
]

export const isStudent = (c?: Category) => !c || c === 'student'
/** Tools for this user's category (MCQ and flashcards are useful to everyone). */
export const toolsFor = (c?: Category) => TOOLS.filter(t => t.for === 'all' || t.for === (isStudent(c) ? 'student' : 'work'))
