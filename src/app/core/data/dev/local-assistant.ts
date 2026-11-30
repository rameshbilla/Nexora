/**
 * DEVELOPMENT-ONLY stand-in for the `financial-assistant` Edge Function. It uses the same
 * on-device engine the app runs in production, so the chat screen can be exercised
 * without Claude or Supabase.
 */
import { AssistantReply } from '../../../shared/models/assistant';
import { Row, TableName } from '../../../shared/models/domain';
import { answerQuestion } from '../../../shared/domain/assistant-engine';

type Db = { [K in TableName]: Row<K>[] };

export function answerLocally(question: string, db: Db, today: Date = new Date()): AssistantReply {
  return answerQuestion(question, db, today).reply;
}
