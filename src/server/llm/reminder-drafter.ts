import 'server-only';
import type { LanguageCode } from '../contracts';
import { ZeroDueBlockedError } from '../errors';
import type { MissedPromiseDetail } from '../payment-pattern/engine';
import { getLLMProvider, type LLMProvider } from './provider';

export function formatRupeesPlain(amountPaise: number): string {
  const rupees = amountPaise / 100;
  return Number.isInteger(rupees) ? rupees.toFixed(0) : rupees.toFixed(2);
}

function buildFallbackReminder(params: {
  customerName: string;
  shopName: string;
  amountRupees: string;
  language: LanguageCode;
  promisedDate?: string | null;
  tone?: 'friendly' | 'firm';
  missedPromises?: ReadonlyArray<MissedPromiseDetail>;
}): string {
  const latestMissed =
    params.missedPromises && params.missedPromises.length > 0
      ? params.missedPromises[params.missedPromises.length - 1]
      : null;

  if (params.tone === 'firm' && latestMissed) {
    const promisedRupees = formatRupeesPlain(latestMissed.amountPaise);
    if (params.language === 'bn') {
      return `নমস্কার ${params.customerName}, ${params.shopName} থেকে বলছি। আপনার মোট ₹${params.amountRupees} বকেয়া রয়েছে (আপনি ${latestMissed.formattedDate} তারিখে ₹${promisedRupees} দেওয়ার কথা বলেছিলেন)। অনুগ্রহ করে আজই কিছু টাকা পাঠিয়ে দিন।`;
    }
    if (params.language === 'banglish') {
      return `Nomoskar ${params.customerName}, ${params.shopName} theke bolchi. Apnar total ₹${params.amountRupees} baki ache (apni ${latestMissed.formattedDate} tarikh e ₹${promisedRupees} dewar kotha bolechilen). Doya kore ajkei kichu taka pathiye din.`;
    }
    return `Namaste ${params.customerName}, reminder from ${params.shopName}: your due is ₹${params.amountRupees}. You promised ₹${promisedRupees} on ${latestMissed.formattedDate} — please send at least a part-payment today.`;
  }

  const datePartEn = params.promisedDate
    ? ` (promised for ${params.promisedDate})`
    : '';
  const datePartBn = params.promisedDate
    ? ` (${params.promisedDate} তারিখে দেওয়ার কথা ছিল)`
    : '';
  const datePartBanglish = params.promisedDate
    ? ` (${params.promisedDate} tarikh e dewar kotha chilo)`
    : '';

  if (params.language === 'bn') {
    return `নমস্কার ${params.customerName}, ${params.shopName} থেকে বলছি। আপনার ₹${params.amountRupees} বকেয়া রয়েছে${datePartBn}। সুবিধা মতো পাঠিয়ে দেবেন। ধন্যবাদ!`;
  }
  if (params.language === 'banglish') {
    return `Nomoskar ${params.customerName}, ${params.shopName} theke bolchi. Apnar ₹${params.amountRupees} baki ache${datePartBanglish}. Subidha moto pathiye deben. Dhonyobad!`;
  }
  return `Namaste ${params.customerName}, polite reminder from ${params.shopName}: your current khata balance is ₹${params.amountRupees}${datePartEn}. Please settle at your convenience. Thank you!`;
}

export async function draftPaymentReminder(params: {
  customerName: string;
  shopName: string;
  amountPaise: number;
  language: LanguageCode;
  promisedDate?: string | null;
  tone?: 'friendly' | 'firm';
  missedPromises?: ReadonlyArray<MissedPromiseDetail>;
  memoryBriefing?: string | null;
  llmProvider?: LLMProvider;
}): Promise<{ reminderText: string; amountPaise: number; language: LanguageCode }> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw new ZeroDueBlockedError();
  }

  const amountRupees = formatRupeesPlain(params.amountPaise);
  const tone = params.tone ?? 'friendly';
  const fallback = buildFallbackReminder({
    customerName: params.customerName,
    shopName: params.shopName,
    amountRupees,
    language: params.language,
    promisedDate: params.promisedDate,
    tone,
    missedPromises: params.missedPromises,
  });

  try {
    const provider = getLLMProvider(params.llmProvider);
    const languageLabel =
      params.language === 'bn'
        ? 'natural polite Bengali script (বাংলা)'
        : params.language === 'banglish'
          ? 'natural polite romanized Banglish (Bengali in English letters)'
          : 'natural polite Indian English';

    const missedLines =
      params.missedPromises && params.missedPromises.length > 0
        ? params.missedPromises
            .map(
              (m) =>
                `₹${formatRupeesPlain(m.amountPaise)} promised on ${m.formattedDate}`,
            )
            .join('; ')
        : '';

    const toneInstruction =
      tone === 'firm'
        ? 'Tone: firm, factual, and specific (mention the missed promise date and amount respectfully, and ask for at least a part-payment today).'
        : 'Tone: warm, friendly, and gentle for a first reminder.';

    const text = await provider.generateText({
      systemPrompt: [
        'Write a single short WhatsApp payment reminder for a neighbourhood kirana shop.',
        `Write strictly in ${languageLabel}.`,
        toneInstruction,
        `You MUST include the exact rupee figure ₹${amountRupees} unchanged.`,
        'Never insult or judge the customer; state only facts. Keep it under 2 sentences. Output only the message text.',
      ].join('\n'),
      userPrompt: [
        `Shop: ${params.shopName}`,
        `Customer: ${params.customerName}`,
        `Exact due: ₹${amountRupees}`,
        params.promisedDate ? `Promised date: ${params.promisedDate}` : '',
        missedLines ? `Missed promises: ${missedLines}` : '',
        params.memoryBriefing
          ? `Customer context (for tone only): ${params.memoryBriefing}`
          : '',
      ]
        .filter(Boolean)
        .join('\n'),
      temperature: 0.3,
    });

    const trimmed = text.trim();
    if (!trimmed || !trimmed.includes(amountRupees)) {
      return {
        reminderText: fallback,
        amountPaise: params.amountPaise,
        language: params.language,
      };
    }

    return {
      reminderText: trimmed,
      amountPaise: params.amountPaise,
      language: params.language,
    };
  } catch {
    return {
      reminderText: fallback,
      amountPaise: params.amountPaise,
      language: params.language,
    };
  }
}
