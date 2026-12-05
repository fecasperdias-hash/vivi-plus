import type { Db } from '../db.js';
import { today } from '../util.js';

export interface MissionDef { id: string; title: string; target: number; rewardCoins: number; rewardPassSeconds?: number }

export const MISSIONS: MissionDef[] = [
  { id: 'chat3', title: 'Converse com 3 pessoas', target: 3, rewardCoins: 10 },
  { id: 'gift1', title: 'Envie um presente', target: 1, rewardCoins: 5 },
  { id: 'call1', title: 'Faça uma chamada de vídeo', target: 1, rewardCoins: 0, rewardPassSeconds: 20 },
];

export const CHECKIN_REWARDS = [10, 10, 15, 15, 20, 20, 50];

/** Soma progresso em uma missão do dia (idempotente por contagem, nunca passa do alvo). */
export async function trackMission(db: Db, userId: string, missionId: string, by = 1): Promise<void> {
  const m = MISSIONS.find((x) => x.id === missionId);
  if (!m) return;
  const day = today();
  await db.run(
    `INSERT INTO mission_progress (user_id,day,mission_id,progress,claimed) VALUES (?,?,?,0,0) ON CONFLICT DO NOTHING`,
    [userId, day, missionId]);
  await db.run(
    `UPDATE mission_progress SET progress = CASE WHEN progress + ? > ? THEN ? ELSE progress + ? END
     WHERE user_id = ? AND day = ? AND mission_id = ?`,
    [by, m.target, m.target, by, userId, day, missionId]);
}
