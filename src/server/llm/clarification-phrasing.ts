import 'server-only';
import type { ClarificationAmbiguityType, LanguageCode } from '../contracts';
import { getLLMProvider, type LLMProvider } from './provider';

export function getFallbackClarificationQuestion(
  ambiguityType: ClarificationAmbiguityType,
  language: LanguageCode,
  attemptCount = 1,
): string {
  if (attemptCount > 1) {
    if (language === 'bn') {
      return 'দয়া করে নিচের কোন অপশনটা চান সেটা বেছে নিন বা দিন/জিনিসের নাম লিখুন।';
    }
    if (language === 'banglish') {
      return 'Please nicher option gulo theke ekta choose korun ba date/item ta likhun.';
    }
    return 'Please tap one of the options below or name the day or item.';
  }

  if (ambiguityType === 'item_variant') {
    if (language === 'bn') {
      return 'কোন ধরনেরটা নিতে চান?';
    }
    if (language === 'banglish') {
      return 'Kon dhoroner ta nite chan?';
    }
    return 'Which one do you mean?';
  }

  if (language === 'bn') {
    return 'কোন অর্ডারটার কথা বলছেন?';
  }
  if (language === 'banglish') {
    return 'Kon order-tar kotha bolchen?';
  }
  return 'Which order do you mean?';
}

export async function phraseClarifyingQuestion(params: {
  ambiguityType: ClarificationAmbiguityType;
  language: LanguageCode;
  rawInputText: string;
  optionTitles: ReadonlyArray<string>;
  attemptCount?: number;
  llmProvider?: LLMProvider;
}): Promise<string> {
  const attemptCount = params.attemptCount ?? 1;
  const fallback = getFallbackClarificationQuestion(
    params.ambiguityType,
    params.language,
    attemptCount,
  );

  try {
    const provider = getLLMProvider(params.llmProvider);
    const langInstruction =
      params.language === 'bn'
        ? 'Write strictly in natural, friendly Bengali script (বাংলা).'
        : params.language === 'banglish'
          ? 'Write strictly in natural, friendly romanized Banglish (Bengali in English letters).'
          : 'Write strictly in natural, friendly Indian English.';

    const text = await provider.generateText({
      systemPrompt: [
        'You are phrasing ONE short clarifying question for a neighbourhood grocery store customer.',
        langInstruction,
        'Rules:',
        '- Output ONLY a single short sentence ending with a question mark (max 14 words).',
        '- Do NOT list the options or invent any dates, prices, or item names.',
        attemptCount > 1
          ? '- Gently ask them to pick one of the options below.'
          : '- Ask which order or which item variant they mean.',
      ].join('\n'),
      userPrompt: `Ambiguity type: ${params.ambiguityType}\nCustomer message: "${params.rawInputText.trim()}"\nOption count: ${params.optionTitles.length}`,
      temperature: 0.2,
    });

    const cleaned = text.trim().replace(/^["']|["']$/g, '');
    if (!cleaned || cleaned.length > 140 || cleaned.includes('\n')) {
      return fallback;
    }
    return cleaned;
  } catch {
    return fallback;
  }
}
