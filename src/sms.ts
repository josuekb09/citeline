import twilio from 'twilio';
import { env, twilioConfigured } from './env';

export async function sendSms(to: string, body: string): Promise<boolean> {
  if (!twilioConfigured()) return false;
  const client = twilio(env.twilioAccountSid, env.twilioAuthToken);
  await client.messages.create({ to, from: env.twilioPhoneNumber, body });
  return true;
}
