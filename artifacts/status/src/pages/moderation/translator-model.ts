type TranslationResponse = { data: { translatedText: string } };
type TranslationRequest = (endpoint: string, options: RequestInit) => Promise<TranslationResponse>;

export type ManualTranslationResult = {
  translatedText: string | null;
  errorMessage: string | null;
};

export async function requestManualTranslation(
  request: TranslationRequest,
  guildId: string,
  text: string,
  targetLanguage: string,
): Promise<ManualTranslationResult> {
  try {
    const { data } = await request(`/guilds/${guildId}/translate`, {
      method: "POST",
      body: JSON.stringify({ text, targetLanguage }),
    });
    return { translatedText: data.translatedText, errorMessage: null };
  } catch (error) {
    return {
      translatedText: null,
      errorMessage: error instanceof Error ? error.message : "Traducerea nu a reușit. Încearcă din nou.",
    };
  }
}
