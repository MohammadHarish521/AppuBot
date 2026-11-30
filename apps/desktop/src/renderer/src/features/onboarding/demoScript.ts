/**
 * The demo bot's script (DemoStep.tsx): a bot to try before anything is set up, on this computer alone. Everything it
 * says is written here; nothing is sent anywhere and no AI runs. Each job is the ask, the lines its work status runs
 * through while a replay of its computer's screen plays (mocks.tsx `MockScreen`), and its reply. Anything typed that
 * isn't one of the jobs gets the same honest answer: it's a demo. Pure: tested with vitest.
 */

/** Which replay of the computer's screen a job plays. */
export type DemoScreen = 'research' | 'form' | 'routine';

export interface DemoJob {
  id: string;
  /** the chip under the chat, and what is "sent" when it's clicked */
  ask: string;
  /** what the work status says, one line after another, while the screen plays */
  steps: readonly string[];
  screen: DemoScreen;
  /** the reply, as bubbles */
  reply: readonly string[];
}

export const DEMO_BOT_NAME = 'Appu';

/** The first bubbles, naming this computer ("Mac", "PC"). */
export function demoGreeting(machine: string): string[] {
  return [
    `Hi, I’m Appu, a demo bot. Nothing you do here leaves this ${machine}.`,
    'Pick a job below and watch me do it on my computer.',
  ];
}

export const DEMO_JOBS: readonly DemoJob[] = [
  {
    id: 'research',
    ask: 'Find the 3 best standing desks under $400 and send me a summary',
    steps: ['Opening the browser', 'Reading reviews on 4 sites', 'Comparing prices', 'Writing your summary'],
    screen: 'research',
    reply: [
      'Here are the 3 best under $400:',
      '1. Lift One, $349: steadiest at full height, 4.7 stars from 2,100 reviews.\n2. Rise S2, $299: quietest motor, 4.6 stars.\n3. Oak Stand, $389: biggest top (160 cm), 4.5 stars.',
      'I sent the summary with links to your email.',
    ],
  },
  {
    id: 'form',
    ask: 'Sign me up for Saturday’s 5K run with my details',
    steps: ['Opening the race page', 'Filling in your name and email', 'Picking the 9:00 start', 'Sending the form'],
    screen: 'form',
    reply: [
      'Done. You’re signed up for Saturday’s 5K, starting at 9:00.',
      'The confirmation is in your inbox. Want me to add it to your calendar?',
    ],
  },
  {
    id: 'routine',
    ask: 'Every morning at 8, text me the weather and my first meeting',
    steps: ['Making a routine', 'Checking the weather', 'Reading your calendar', 'Texting you on Telegram'],
    screen: 'routine',
    reply: [
      'Set. Every day at 8:00 I’ll text you on Telegram, wherever you are.',
      'Today: 18° and sunny. First meeting: Design review at 10:30.',
    ],
  },
];

/** The answer to anything typed that isn't a job. */
export const DEMO_TYPED_REPLY: readonly string[] = [
  'This is a demo, so I can only show the jobs below.',
  'Set up AppuBot and I’ll do what you just asked for real.',
];

/** how long each status line shows, and the pause before the reply */
export const DEMO_STEP_MS = 1500;
export const DEMO_REPLY_GAP_MS = 500;
/** how long the bot "reads" before it starts */
export const DEMO_ACK_MS = 700;

/** The job a sent text is (a chip's ask, typed or clicked), or null. */
export function demoJobFor(text: string): DemoJob | null {
  const t = text.trim().toLowerCase();
  return DEMO_JOBS.find((j) => j.ask.toLowerCase() === t) ?? null;
}

/** When each status line starts and when the reply comes, in ms from the ask. */
export function demoTimeline(job: Pick<DemoJob, 'steps'>): { steps: number[]; reply: number } {
  const steps = job.steps.map((_, i) => DEMO_ACK_MS + i * DEMO_STEP_MS);
  return { steps, reply: DEMO_ACK_MS + job.steps.length * DEMO_STEP_MS + DEMO_REPLY_GAP_MS };
}

/** The jobs still to try (each once), so the chips change as they're done. */
export function jobsLeft(done: readonly string[]): DemoJob[] {
  return DEMO_JOBS.filter((j) => !done.includes(j.id));
}
