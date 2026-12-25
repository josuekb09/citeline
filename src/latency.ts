export type TurnLog = {
  sessionId: string;
  turn: number;
  promptChars: number;
  toolMs: number;
  totalMs: number;
  level: string;
  sources: string[];
  failed?: string[];
};

export function logTurn(entry: TurnLog): void {
  console.log(JSON.stringify({ tag: 'turn', at: new Date().toISOString(), ...entry }));
}
