import { GoogleGenAI, Modality } from "@google/genai";

const KHMER_PROMPT_TEMPLATE = `អ្នកគឺជាអ្នកសរសេរស្គ្រីបអាជីពសម្រាប់ YouTube ដែលមានជំនាញខាងរឿងរន្ធត់ និងភ័យរន្ធត់។

សូមសរសេរស្គ្រីបនិទានរឿងពេញលេញមួយដែលមាន [WORD_COUNT] ពាក្យ សម្រាប់វីដេអូ YouTube ដ៏គួរឱ្យខ្លាច។

ស្គ្រីបត្រូវតែជាភាសាខ្មែរទាំងស្រុង។

ប្រធានបទ៖ [TOPIC]

តម្រូវការ៖
១. ប្រវែង៖ ប្រហែល [WORD_COUNT] ពាក្យ។
២. ភាសា៖ ភាសាខ្មែរ​ តែប៉ុណ្ណោះ។
៣. ទម្រង់៖ មានលក្ខណៈវិជ្ជាជីវៈ, dramatic និងគួរឱ្យខ្លាចបំផុត។
៤. ការណែនាំអំពីអារម្មណ៍៖ អ្នកត្រូវតែរួមបញ្ចូលការណែនាំលម្អិតសម្រាប់អ្នកនិទានរឿងនៅក្នុងវង់ក្រចក ( ) ដើម្បីបង្ហាញពីអារម្មណ៍ និងចង្វាក់នៃការនិយាយ។
៥. នៅដើម ឬចុងបញ្ចប់នៃស្គ្រីប សូមបញ្ចូលការស្វាគមន៍ ឬការអរគុណដល់អ្នកទស្សនា ហើយនិយាយឈ្មោះឆានែល "ភ្លើងខ្មោច"។

ឧទាហរណ៍នៃការណែនាំ៖
(ផ្អាកបន្តិច...)
(និយាយខ្សឹបៗ)
(សំឡេងតក់ស្លុត)
(ស្រែកដោយការភ័យខ្លាច)
(និយាយលឿនៗ)
(តន្ត្រី​រន្ធត់​ចាប់ផ្តើម)

សូមចាប់ផ្តើមស្គ្រីប។`;

export const generateKhmerHorrorScript = async (topic: string, wordCount: number): Promise<string> => {
  if (!topic.trim()) {
    throw new Error("Topic cannot be empty.");
  }

  if (!process.env.API_KEY) {
    // In a real production app, this would be a more user-friendly error.
    // For this environment, we assume the key is present.
    console.error("API_KEY environment variable not set.");
    throw new Error("API key is not configured. Please contact support.");
  }
  
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  const fullPrompt = KHMER_PROMPT_TEMPLATE
    .replace('[TOPIC]', topic)
    .replace(/\[WORD_COUNT\]/g, wordCount.toString());

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: fullPrompt,
    });

    const text = response.text;
    if (!text) {
        throw new Error("Received an empty response from the API.");
    }
    return text;
  } catch (error) {
    console.error("Error generating script:", error);
    if (error instanceof Error) {
      throw new Error(`Failed to generate script: ${error.message}`);
    }
    throw new Error("An unknown error occurred while generating the script.");
  }
};

/**
 * Removes instructional text, timestamps, and speaker labels from a script.
 * @param script The script text to clean.
 * @returns The cleaned script text, ready for TTS.
 */
export const cleanScriptForTTS = (script: string): string => {
    // Removes content in parentheses (e.g., instructions), brackets (e.g., timestamps),
    // and speaker labels (e.g., **Narrator:**).
    return script.replace(/\(.*?\)|\[.*?\]|\*\*.*?\:\s*/g, '').trim();
}


export const generateAudioFromScript = async (script: string, voice: string): Promise<string> => {
  if (!script.trim()) {
    throw new Error("Script text cannot be empty.");
  }
  if (!process.env.API_KEY) {
    throw new Error("API key is not configured.");
  }

  const cleanedScript = cleanScriptForTTS(script);

  if (!cleanedScript) {
    throw new Error("The script contains only instructional text and nothing to narrate.");
  }
  
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

  try {
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: cleanedScript }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error("Received no audio data from the API.");
    }
    return base64Audio;
  } catch (error) {
    console.error("Error generating audio:", error);
    if (error instanceof Error) {
      throw new Error(`Failed to generate audio: ${error.message}`);
    }
    throw new Error("An unknown error occurred while generating the audio.");
  }
};