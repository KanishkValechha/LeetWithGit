import { z } from 'zod';
import { submissionSchema } from './submission';

export const runtimeMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('queue-submission'), payload: submissionSchema }),
  z.object({ type: z.literal('retry-now') }),
  z.object({ type: z.literal('start-github-login'), id: z.string() }),
  z.object({ type: z.literal('refresh-github-auth') }),
  z.object({ type: z.literal('disconnect') }),
]);
