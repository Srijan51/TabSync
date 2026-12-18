import 'server-only';
import type { LanguageCode } from '../contracts';
import { ZeroDueBlockedError } from '../errors';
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
}): string {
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
  llmProvider?: LLMProvider;
}): Promise<{ reminderText: string; amountPaise: number; language: LanguageCode }> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw new ZeroDueBlockedError();
  }

  const amountRupees = formatRupeesPlain(params.amountPaise);
  const fallback = buildFallbackReminder({
    customerName: params.customerName,
    shopName: params.shopName,
    amountRupees,
    language: params.language,
    promisedDate: params.promisedDate,
  });

  try {
    const provider = getLLMProvider(params.llmProvider);
    const languageLabel =
      params.language === 'bn'
        ? 'natural polite Bengali script (বাংলা)'
        : params.language === 'banglish'
          ? 'natural polite romanized Banglish (Bengali in English letters)'
          : 'natural polite Indian English';

    const text = await provider.generateText({
      systemPrompt: [
        'Write a single short, polite WhatsApp payment reminder for a neighbourhood kirana shop.',
        `Write strictly in ${languageLabel}.`,
        `You MUST include the exact rupee figure ₹${amountRupees} unchanged.`,
        'Keep it under 2 sentences, warm and respectful. Output only the message text.',
      ].join('\n'),
      userPrompt: [
        `Shop: ${params.shopName}`,
        `Customer: ${params.customerName}`,
        `Exact due: ₹${amountRupees}`,
        params.promisedDate ? `Promised date: ${params.promisedDate}` : '',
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
