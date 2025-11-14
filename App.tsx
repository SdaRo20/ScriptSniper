import React, { useState, useCallback, useEffect, useRef } from 'react';
import { generateKhmerHorrorScript, generateAudioFromScript, cleanScriptForTTS } from './services/geminiService';

// --- Type Definitions ---
interface HistoryItem {
  id: number;
  topic: string;
  script: string;
  wordCount: number;
  date: string;
}


// --- Audio Helper Functions ---

// Decodes a base64 string into a 16-bit PCM Int16Array
function decodeBase64ToPCM(base64: string): Int16Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

// Creates a WAV file Blob from raw PCM data to be used in an <audio> tag
function createWavBlobFromPCM(pcmData: Int16Array): Blob {
    const sampleRate = 24000; // Gemini TTS sample rate
    const numChannels = 1;
    const bitsPerSample = 16;
    
    const header = new ArrayBuffer(44);
    const view = new DataView(header);
    
    const writeString = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
            view.setUint8(offset + i, str.charCodeAt(i));
        }
    };

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + pcmData.byteLength, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
    view.setUint16(32, numChannels * (bitsPerSample / 8), true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, pcmData.byteLength, true);

    return new Blob([header, pcmData], { type: 'audio/wav' });
}

// Splits a long script into manageable chunks, preferring paragraph breaks.
const CHUNK_CHAR_LIMIT = 4500; // A safe limit for the TTS API
function splitScriptIntoChunks(text: string, maxLength: number): string[] {
    const paragraphs = text.split(/(\r\n|\n){2,}/).filter(p => p && p.trim().length > 0);
    const chunks: string[] = [];
    let currentChunk = "";

    for (const paragraph of paragraphs) {
        if (currentChunk.length > 0 && currentChunk.length + paragraph.length + 2 > maxLength) {
            chunks.push(currentChunk);
            currentChunk = paragraph;
        } else {
            currentChunk += (currentChunk.length > 0 ? "\n\n" : "") + paragraph;
        }
    }
    if (currentChunk.length > 0) {
        chunks.push(currentChunk);
    }

    // If any chunk is still too long (from a very long paragraph), hard-split it.
    const finalChunks: string[] = [];
    for (const chunk of chunks) {
        if (chunk.length > maxLength) {
            for (let i = 0; i < chunk.length; i += maxLength) {
                finalChunks.push(chunk.substring(i, i + maxLength));
            }
        } else {
            finalChunks.push(chunk);
        }
    }
    return finalChunks;
}


// --- Helper Components (defined outside the main component) ---

const GhostIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
  >
    <path
      fillRule="evenodd"
      d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM9.375 8.25a.975.975 0 0 0 0 1.95h.038a.975.975 0 0 0 0-1.95h-.038Zm4.25 0a.975.975 0 0 0 0 1.95h.038a.975.975 0 0 0 0-1.95h-.038ZM12 18a5.25 5.25 0 0 0 5.25-5.25H6.75A5.25 5.25 0 0 0 12 18Z"
      clipRule="evenodd"
    />
  </svg>
);

const ClipboardIcon: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375-3.375-3.375" />
    </svg>
);

const CheckIcon: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
    </svg>
);

const SpeakerIcon: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.01 9.01 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z" />
    </svg>
);

const HistoryIcon: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25" />
    </svg>
);

const TrashIcon: React.FC<{ className?: string }> = ({ className }) => (
    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className={className}>
        <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.124-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.077-2.09.921-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
    </svg>
);

const Spinner: React.FC<{ text?: string }> = ({ text = "Summoning spirits... please wait."}) => (
    <div className="flex flex-col items-center justify-center space-y-4">
        <div className="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-red-500"></div>
        <p className="text-red-300">{text}</p>
    </div>
);

interface ScriptDisplayProps {
    script: string;
    onConvertToAudio: () => void;
}
const ScriptDisplay: React.FC<ScriptDisplayProps> = ({ script, onConvertToAudio }) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = useCallback(() => {
        navigator.clipboard.writeText(script).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        });
    }, [script]);

    return (
        <div className="relative w-full bg-gray-900/50 backdrop-blur-sm border border-gray-700 rounded-lg shadow-lg">
            <div className="p-4 sm:p-6 h-[50vh] overflow-y-auto">
                <p className="text-gray-300 whitespace-pre-wrap font-mono text-sm leading-relaxed">
                    {script}
                </p>
            </div>
            <div className="absolute top-2 right-2 flex items-center space-x-2">
                 <button
                    onClick={onConvertToAudio}
                    className="flex items-center px-3 py-2 text-sm font-medium text-gray-300 bg-gray-800 border border-gray-700 rounded-md hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-red-500 transition-all duration-200"
                    aria-label="Convert script to audio"
                >
                    <SpeakerIcon className="w-4 h-4 mr-2" />
                    Audio
                </button>
                <button
                    onClick={handleCopy}
                    className="flex items-center px-3 py-2 text-sm font-medium text-gray-300 bg-gray-800 border border-gray-700 rounded-md hover:bg-gray-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-red-500 transition-all duration-200"
                    aria-label="Copy script to clipboard"
                >
                    {copied ? (
                        <>
                            <CheckIcon className="w-4 h-4 mr-2 text-green-400" />
                            Copied!
                        </>
                    ) : (
                        <>
                            <ClipboardIcon className="w-4 h-4 mr-2" />
                            Copy
                        </>
                    )}
                </button>
            </div>
        </div>
    );
};

const NARRATOR_VOICES = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'];

const AudioConversionModal: React.FC<{
    isOpen: boolean;
    onClose: () => void;
    script: string;
}> = ({ isOpen, onClose, script }) => {
    const [selectedVoice, setSelectedVoice] = useState(NARRATOR_VOICES[0]);
    const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
    const [audioSrcs, setAudioSrcs] = useState<string[]>([]);
    const [audioError, setAudioError] = useState<string | null>(null);
    const [generationProgress, setGenerationProgress] = useState<string | null>(null);
    const modalRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!isOpen) {
            // Cleanup on close
            audioSrcs.forEach(URL.revokeObjectURL);
            setAudioSrcs([]);
            setAudioError(null);
            setIsGeneratingAudio(false);
            setGenerationProgress(null);
        }
    }, [isOpen, audioSrcs]);

    const handleGenerateAudio = async () => {
        setIsGeneratingAudio(true);
        setAudioError(null);
        setGenerationProgress(null);
        audioSrcs.forEach(URL.revokeObjectURL);
        setAudioSrcs([]);

        try {
            const cleanedScript = cleanScriptForTTS(script);
            if (!cleanedScript) {
                throw new Error("The script contains only instructional text and nothing to narrate.");
            }

            const scriptChunks = splitScriptIntoChunks(cleanedScript, CHUNK_CHAR_LIMIT);
            const totalChunks = scriptChunks.length;
            const generatedUrls: string[] = [];
            
            if (totalChunks === 0) {
                 throw new Error("Script is empty after cleaning.");
            }

            for (let i = 0; i < totalChunks; i++) {
                if (totalChunks > 1) {
                    setGenerationProgress(`Generating audio part ${i + 1} of ${totalChunks}...`);
                }
                const base64Audio = await generateAudioFromScript(scriptChunks[i], selectedVoice);
                const pcmData = decodeBase64ToPCM(base64Audio);
                const wavBlob = createWavBlobFromPCM(pcmData);
                const url = URL.createObjectURL(wavBlob);
                generatedUrls.push(url);
                setAudioSrcs([...generatedUrls]); // Update state incrementally
            }
        } catch (err) {
            if (err instanceof Error) {
                setAudioError(err.message);
            } else {
                setAudioError("An unexpected error occurred during audio generation.");
            }
        } finally {
            setIsGeneratingAudio(false);
            setGenerationProgress(null);
        }
    };
    
    if (!isOpen) return null;

    return (
        <div 
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={onClose}
        >
            <div 
              ref={modalRef}
              className="bg-gray-800 border border-gray-700 rounded-xl shadow-2xl w-full max-w-2xl text-gray-200 flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
                <header className="flex items-center justify-between p-4 border-b border-gray-700 flex-shrink-0">
                    <h2 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-red-500 to-red-300">Generate Audio Narration</h2>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-gray-700">&times;</button>
                </header>

                <main className="p-6 space-y-6 overflow-y-auto">
                    <div className="space-y-2">
                        <label htmlFor="voice-select" className="block text-sm font-medium text-gray-300">
                            Select Narrator Voice
                        </label>
                        <select
                            id="voice-select"
                            value={selectedVoice}
                            onChange={(e) => setSelectedVoice(e.target.value)}
                            disabled={isGeneratingAudio}
                            className="w-full p-3 bg-gray-900 border border-gray-600 rounded-md focus:ring-2 focus:ring-red-500 focus:border-red-500 transition duration-200 text-gray-200"
                        >
                            {NARRATOR_VOICES.map(voice => (
                                <option key={voice} value={voice}>{voice}</option>
                            ))}
                        </select>
                    </div>
                    
                    <button
                        onClick={handleGenerateAudio}
                        disabled={isGeneratingAudio}
                        className="w-full flex justify-center items-center px-6 py-3 text-lg font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-800 focus:ring-red-500 disabled:bg-red-900/50 disabled:text-gray-400 disabled:cursor-not-allowed transition-colors"
                    >
                        {isGeneratingAudio ? (generationProgress || 'Generating Audio...') : 'Generate Audio'}
                    </button>
                    
                    <div className="min-h-[100px] flex items-center justify-center w-full p-4 bg-gray-900/50 rounded-lg">
                        {isGeneratingAudio && <Spinner text={generationProgress || "Generating audio..."}/>}
                        {audioError && <div className="text-center p-4 bg-red-900/50 border border-red-700 rounded-lg w-full"><p className="font-semibold">Audio Generation Failed</p><p className="text-red-300 mt-1 text-sm">{audioError}</p></div>}
                        
                        {!isGeneratingAudio && audioSrcs.length > 0 && (
                            <div className="w-full space-y-4">
                                {audioSrcs.map((src, index) => (
                                    <div key={src} className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4">
                                        <span className="font-semibold text-gray-400 flex-shrink-0">Part {index + 1}:</span>
                                        <audio controls src={src} className="w-full" />
                                    </div>
                                ))}
                            </div>
                        )}

                        {!isGeneratingAudio && !audioError && audioSrcs.length === 0 && (
                            <div className="text-center text-gray-500">
                                <p>Your generated audio will appear here.</p>
                            </div>
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
};

const WORD_COUNT_OPTIONS = [
    { value: 1000, label: 'Approx. 1000 words' },
    { value: 2000, label: 'Approx. 2000 words' },
    { value: 3000, label: 'Approx. 3000 words' },
    { value: 5000, label: 'Approx. 5000 words' },
];

const HistorySidebar: React.FC<{
    isOpen: boolean;
    onClose: () => void;
    history: HistoryItem[];
    onLoad: (item: HistoryItem) => void;
    onDelete: (id: number) => void;
    onClear: () => void;
}> = ({ isOpen, onClose, history, onLoad, onDelete, onClear }) => {
    return (
        <>
            <div 
                className={`fixed inset-0 bg-black/60 z-40 transition-opacity duration-300 ${isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
                onClick={onClose}
            ></div>
            <div
                className={`fixed top-0 right-0 h-full w-full max-w-sm bg-gray-800 border-l border-gray-700 shadow-2xl z-50 transform transition-transform duration-300 ease-in-out ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
            >
                <div className="flex flex-col h-full">
                    <header className="flex items-center justify-between p-4 border-b border-gray-700 flex-shrink-0">
                        <h2 className="text-xl font-bold text-gray-200">Generation History</h2>
                        <button onClick={onClose} className="p-2 rounded-full hover:bg-gray-700 transition-colors" aria-label="Close history">&times;</button>
                    </header>
                    
                    <main className="flex-grow overflow-y-auto">
                        {history.length === 0 ? (
                            <div className="flex items-center justify-center h-full text-center text-gray-500 px-4">
                                <p>Your generated scripts will be saved here.</p>
                            </div>
                        ) : (
                            <ul className="divide-y divide-gray-700">
                                {history.map(item => (
                                    <li key={item.id} className="group p-4 hover:bg-gray-700/50 transition-colors">
                                        <div className="flex items-start justify-between">
                                            <div 
                                                className="flex-grow cursor-pointer" 
                                                onClick={() => onLoad(item)}
                                            >
                                                <p className="font-semibold text-gray-200 truncate pr-2" title={item.topic}>{item.topic}</p>
                                                <p className="text-sm text-gray-400">
                                                    {new Date(item.date).toLocaleString()} &middot; {item.wordCount} words
                                                </p>
                                            </div>
                                            <button 
                                                onClick={() => onDelete(item.id)}
                                                className="p-2 rounded-md text-gray-500 hover:text-red-400 hover:bg-red-900/50 transition-colors flex-shrink-0"
                                                aria-label={`Delete script about ${item.topic}`}
                                            >
                                                <TrashIcon className="w-5 h-5" />
                                            </button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </main>

                    {history.length > 0 && (
                        <footer className="p-4 border-t border-gray-700 flex-shrink-0">
                            <button
                                onClick={onClear}
                                className="w-full px-4 py-2 text-sm font-semibold text-red-300 bg-red-900/50 border border-red-700 rounded-md hover:bg-red-800/50 hover:border-red-600 transition-colors"
                            >
                                Clear All History
                            </button>
                        </footer>
                    )}
                </div>
            </div>
        </>
    );
};

// --- Main App Component ---

export default function App() {
  const [topic, setTopic] = useState<string>('រឿង ភ្លើងខ្មោច');
  const [wordCount, setWordCount] = useState<number>(1000);
  const [script, setScript] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isAudioModalOpen, setIsAudioModalOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  // Load history from localStorage on initial render
  useEffect(() => {
    try {
      const storedHistory = localStorage.getItem('khmerHorrorScriptHistory');
      if (storedHistory) {
        setHistory(JSON.parse(storedHistory));
      }
    } catch (e) {
      console.error("Failed to parse history from localStorage", e);
      setHistory([]);
    }
  }, []);

  // Save history to localStorage whenever it changes
  useEffect(() => {
    try {
        localStorage.setItem('khmerHorrorScriptHistory', JSON.stringify(history));
    } catch (e) {
        console.error("Failed to save history to localStorage", e);
    }
  }, [history]);

  const handleGenerateScript = async () => {
    if (!topic.trim()) {
      setError("Please enter a topic for your horror story.");
      return;
    }

    setIsLoading(true);
    setError(null);
    setScript('');

    try {
      const generatedScript = await generateKhmerHorrorScript(topic, wordCount);
      setScript(generatedScript);
      
      // Save to history
      const newHistoryItem: HistoryItem = {
          id: Date.now(),
          topic,
          script: generatedScript,
          wordCount,
          date: new Date().toISOString()
      };
      setHistory(prevHistory => [newHistoryItem, ...prevHistory]);

    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("An unexpected error occurred.");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadFromHistory = (item: HistoryItem) => {
    setTopic(item.topic);
    setWordCount(item.wordCount);
    setScript(item.script);
    setError(null);
    setIsHistoryOpen(false);
  };

  const handleDeleteFromHistory = (id: number) => {
    setHistory(prevHistory => prevHistory.filter(item => item.id !== id));
  };
  
  const handleClearHistory = () => {
      if (window.confirm("Are you sure you want to delete all your script history? This action cannot be undone.")) {
          setHistory([]);
      }
  };

  return (
    <div className="min-h-screen bg-gray-900 text-gray-200 font-sans flex flex-col items-center p-4 sm:p-6 lg:p-8">
      <main className="w-full max-w-4xl mx-auto flex flex-col items-center space-y-8">
        <header className="w-full text-center relative">
          <div className="absolute top-0 right-0">
             <button 
                onClick={() => setIsHistoryOpen(true)}
                className="p-2 text-gray-400 hover:text-red-400 transition-colors rounded-full hover:bg-gray-800"
                aria-label="View generation history"
              >
                  <HistoryIcon className="w-7 h-7" />
              </button>
          </div>
          <GhostIcon className="w-16 h-16 mx-auto text-red-500 mb-4" />
          <h1 className="text-4xl sm:text-5xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-red-500 to-red-300">
            Khmer Horror Script Generator
          </h1>
          <p className="mt-4 text-lg text-gray-400 max-w-2xl mx-auto">
            Unleash your darkest stories. Enter a topic and let Gemini conjure a professional, terrifying YouTube script in Khmer.
          </p>
        </header>

        <section className="w-full p-6 bg-gray-800/50 backdrop-blur-sm border border-gray-700 rounded-lg shadow-xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
            <div className="sm:col-span-2">
                <label htmlFor="topic-input" className="block text-sm font-medium text-gray-300">
                    Horror Story Topic (in Khmer or English)
                </label>
                <textarea
                    id="topic-input"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g., រឿងផ្ទះខ្មោចលងនៅកំពត"
                    className="w-full mt-1 p-3 bg-gray-900 border border-gray-600 rounded-md focus:ring-2 focus:ring-red-500 focus:border-red-500 transition duration-200 text-gray-200 placeholder-gray-500 resize-none"
                    rows={3}
                    disabled={isLoading}
                />
            </div>
             <div>
                <label htmlFor="word-count-select" className="block text-sm font-medium text-gray-300">
                    Script Length
                </label>
                <select
                    id="word-count-select"
                    value={wordCount}
                    onChange={(e) => setWordCount(Number(e.target.value))}
                    disabled={isLoading}
                    className="w-full mt-1 p-3 bg-gray-900 border border-gray-600 rounded-md focus:ring-2 focus:ring-red-500 focus:border-red-500 transition duration-200 text-gray-200"
                    style={{ height: '4.8rem' }}
                >
                    {WORD_COUNT_OPTIONS.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                </select>
            </div>
          </div>
          <button
            onClick={handleGenerateScript}
            disabled={isLoading || !topic.trim()}
            className="w-full flex justify-center items-center px-6 py-3 text-lg font-semibold text-white bg-red-700 rounded-md hover:bg-red-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-gray-900 focus:ring-red-500 disabled:bg-red-900/50 disabled:text-gray-400 disabled:cursor-not-allowed transition-all duration-300 ease-in-out transform hover:scale-105 disabled:transform-none"
          >
            {isLoading ? 'Generating...' : 'Generating Script'}
          </button>
        </section>

        <section className="w-full">
            <div className="min-h-[50vh] flex items-center justify-center w-full">
                {isLoading && <Spinner />}
                {error && <div className="text-center p-6 bg-red-900/50 border border-red-700 rounded-lg"><p className="font-semibold">An Error Occurred</p><p className="text-red-300 mt-2">{error}</p></div>}
                {!isLoading && !error && script && <ScriptDisplay script={script} onConvertToAudio={() => setIsAudioModalOpen(true)} />}
                {!isLoading && !error && !script && (
                    <div className="text-center text-gray-500 p-8 border-2 border-dashed border-gray-700 rounded-lg">
                        <p className="text-xl font-semibold">Your generated script will appear here...</p>
                        <p className="mt-2">Enter a topic above and click "Generate Script" to begin.</p>
                    </div>
                )}
            </div>
        </section>
      </main>
      <footer className="w-full max-w-4xl mx-auto text-center text-gray-600 pt-8 mt-auto">
        <p>Powered by Google Gemini</p>
      </footer>
      
      <AudioConversionModal 
        isOpen={isAudioModalOpen} 
        onClose={() => setIsAudioModalOpen(false)} 
        script={script} 
      />

      <HistorySidebar
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        history={history}
        onLoad={handleLoadFromHistory}
        onDelete={handleDeleteFromHistory}
        onClear={handleClearHistory}
      />
    </div>
  );
}
