// The sample content of `pnpm ailab:seed` (fictional): a College Handbook of 15 short documents and 12 test questions, 4 visible and 8
// hidden. Written so that some answers use other words than the question (retrieval by words must work for it) and so that small chunks
// lose context. Every expected snippet occurs literally (after whitespace and case normalisation) in exactly one document.

export interface SampleDocument {
  title: string;
  body: string;
}
export interface SampleGold {
  question: string;
  expectedSnippet: string;
  visible: boolean;
}

export const HANDBOOK_TITLE = 'College Handbook (sample)';
export const HANDBOOK_DESCRIPTION =
  'A fictional college handbook: library, attendance, exams, hostel, fees, placements and campus rules. Use it to see how chunk size and top-k change what a retriever finds.';

export const HANDBOOK_DOCUMENTS: SampleDocument[] = [
  {
    title: 'Library hours',
    body: 'The central library is open from 8:30 in the morning until 8:00 in the evening on weekdays. On Saturdays it closes at 1:00 in the afternoon. During examination weeks the reading hall stays open until midnight. The library is closed on Sundays and public holidays.',
  },
  {
    title: 'Borrowing books',
    body: 'Every student may keep up to four books at a time for 14 days. Final-year students may keep six books. A book can be renewed twice if nobody has reserved it. Reference books and past examination papers never leave the reading hall.',
  },
  {
    title: 'Late fines',
    body: 'A book returned after its due date costs Rs. 2 for each day it is late. The fine stops growing at Rs. 200, and the student must then pay for a lost-book replacement. Fines are paid at the accounts counter and not at the library desk.',
  },
  {
    title: 'Attendance rules',
    body: 'A student must attend at least 75 percent of the classes in every course to sit the end-of-term examination. Students who fall between 65 and 74 percent may apply for condonation with a medical certificate. Below 65 percent no condonation is possible and the course must be repeated.',
  },
  {
    title: 'Leave applications',
    body: 'Leave of more than three days must be applied for in writing to the head of department before the leave begins. Sick leave needs a certificate from a registered doctor within five days of returning.',
  },
  {
    title: 'Re-evaluation of papers',
    body: 'A student who is unhappy with a mark may ask for re-evaluation within 10 days of the results being published. The fee is Rs. 500 for each paper. If the marks rise, the fee is returned in full.',
  },
  {
    title: 'Grading scale',
    body: 'Marks are converted into grades: 90 and above is an O grade, 80 to 89 is A+, 70 to 79 is A, 60 to 69 is B, and 50 to 59 is C. Below 50 is a fail. The pass mark in every course is 50 percent.',
  },
  {
    title: 'Hostel rules',
    body: 'Hostel gates close at 9:30 in the evening for first-year students and at 10:30 for everyone else. Visitors are allowed only in the common room between 4:00 and 6:00 in the afternoon. Cooking inside the rooms is not allowed.',
  },
  {
    title: 'Hostel fees',
    body: 'The hostel fee for one year is Rs. 48,000, which includes food. It is paid in two equal instalments, one in June and one in December. A student who leaves the hostel before the end of the year gets back the unused months of food charges only.',
  },
  {
    title: 'Scholarships',
    body: 'The merit scholarship covers half of the tuition fee for the student who ranks first in each department every year. Students whose family income is below Rs. 2,50,000 can apply for the need-based fee waiver by 31 July.',
  },
  {
    title: 'Placement cell',
    body: 'The placement cell invites companies from September to February. A student with more than two active backlogs cannot sit for campus drives. Every student must register with the cell and upload a resume before the first drive.',
  },
  {
    title: 'Internships',
    body: 'A summer internship of at least six weeks is required for the degree. Students submit a report of 20 pages and a letter from the company within two weeks after the internship ends. The internship carries two credits.',
  },
  {
    title: 'Anti-ragging policy',
    body: 'Ragging in any form is a punishable offence. A student found ragging can be suspended for a full semester and may be reported to the police. Complaints can be sent at any time to the anti-ragging committee through the red box near the main gate.',
  },
  {
    title: 'Wi-Fi and computer labs',
    body: 'Campus Wi-Fi is free for students and needs the college login. Streaming videos is blocked between 9 in the morning and 4 in the afternoon. Computer labs are open until 6:00 in the evening and a student must carry the identity card to enter.',
  },
  {
    title: 'Identity cards',
    body: 'A lost identity card must be reported to the office on the same day. A replacement costs Rs. 150 and takes three working days. Without an identity card a student cannot enter the library or the labs.',
  },
];

export const HANDBOOK_GOLD: SampleGold[] = [
  {
    visible: true,
    question: 'When does the library shut on Saturday?',
    expectedSnippet: 'closes at 1:00 in the afternoon',
  },
  {
    visible: true,
    question: 'How many books can a first-year student borrow at one time?',
    expectedSnippet: 'up to four books at a time for 14 days',
  },
  {
    visible: true,
    question: 'What happens if I attend only 70% of my classes?',
    expectedSnippet: 'may apply for condonation with a medical certificate',
  },
  {
    visible: true,
    question: 'How much does it cost to have an exam paper checked again?',
    expectedSnippet: 'Rs. 500 for each paper',
  },
  {
    visible: false,
    question: 'What is the daily penalty for an overdue book?',
    expectedSnippet: 'Rs. 2 for each day it is late',
  },
  {
    visible: false,
    question: 'Which grade does a score of 85 get?',
    expectedSnippet: '80 to 89 is A+',
  },
  {
    visible: false,
    question: 'What time must new hostel residents be back at night?',
    expectedSnippet: 'close at 9:30 in the evening for first-year students',
  },
  {
    visible: false,
    question: 'Who can get the need-based fee waiver?',
    expectedSnippet: 'family income is below Rs. 2,50,000',
  },
  {
    visible: false,
    question: 'How many backlogs stop a student from campus recruitment?',
    expectedSnippet: 'more than two active backlogs',
  },
  {
    visible: false,
    question: 'How long must a summer internship last?',
    expectedSnippet: 'at least six weeks',
  },
  {
    visible: false,
    question: 'How do I report harassment by senior students?',
    expectedSnippet: 'through the red box near the main gate',
  },
  {
    visible: false,
    question: 'What do I need to carry to get into the computer lab?',
    expectedSnippet: 'must carry the identity card to enter',
  },
];
