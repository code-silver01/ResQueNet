"use client";

import React, { useState, useEffect, useRef } from "react";

interface VoiceIntakeModalProps {
  onTriageComplete: (incident: any, transcript: string) => void;
}

const SAMPLE_VOICE_PROMPTS = [
  {
    label: "Solo Drowning Emergency",
    text: "I'm drowning! I am all alone in the water near the canal bridge, please hurry I cannot stay afloat!",
  },
  {
    label: "Panting & Panicking (Family Trapped)",
    text: "I can't breathe... the water is up to our chest! We are four people trapped on a car roof, my grandmother is elderly and cannot walk! Please help, hurry!",
  },
  {
    label: "Trauma Injury (Metro Pillar 142)",
    text: "Emergency assistance needed near Metro pillar 142. One person has severe head bleeding from debris impact and cannot move. We need an ambulance and medical evacuation.",
  },
  {
    label: "Calm Survivor (Shelter Need)",
    text: "Hello, we are safe on high ground near Community Center with three children. We need dry shelter, drinking water, and safe transport.",
  },
];

export default function VoiceIntakeModal({ onTriageComplete }: VoiceIntakeModalProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [processing, setProcessing] = useState(false);
  const [dispatcherMessage, setDispatcherMessage] = useState<string | null>(null);
  const [distressTag, setDistressTag] = useState<string | null>(null);
  const [urgencyTag, setUrgencyTag] = useState<string | null>(null);
  const [voiceProvider, setVoiceProvider] = useState<string | null>(null);
  const [speechSupported, setSpeechSupported] = useState(true);

  const recognitionRef = useRef<any>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = "en-US";

        recognition.onresult = (event: any) => {
          let current = "";
          for (let i = 0; i < event.results.length; i++) {
            current += event.results[i][0].transcript + " ";
          }
          setTranscript(current.trim());
        };

        recognition.onerror = (event: any) => {
          console.warn("Speech recognition notice:", event.error);
          setIsRecording(false);
        };

        recognition.onend = () => {
          setIsRecording(false);
        };

        recognitionRef.current = recognition;
      } catch (e) {
        setSpeechSupported(false);
      }
    } else {
      setSpeechSupported(false);
    }

    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
      }
    };
  }, []);

  const toggleRecording = () => {
    if (isRecording) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsRecording(false);
    } else {
      setTranscript("");
      setDispatcherMessage(null);
      setDistressTag(null);
      setUrgencyTag(null);
      try {
        recognitionRef.current?.start();
        setIsRecording(true);
      } catch (err) {
        console.warn("Could not start recognition:", err);
      }
    }
  };

  const handleProcessVoice = async (textToProcess?: string) => {
    const text = (textToProcess || transcript).trim();
    if (!text) return;

    if (isRecording) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsRecording(false);
    }

    setProcessing(true);
    setDispatcherMessage(null);

    try {
      const res = await fetch("/api/voice/triage-and-speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: text }),
      });

      const data = await res.json();
      if (data.success) {
        setDistressTag(data.triage.distress_state);
        setUrgencyTag(data.triage.urgency_level);
        setDispatcherMessage(data.triage.survival_speech_message);
        setVoiceProvider(data.voiceProvider || "browser");

        // Play audio (ElevenLabs if generated, otherwise fallback to Web Speech)
        if (data.audioBase64) {
          if (currentAudioRef.current) {
            currentAudioRef.current.pause();
          }
          const audio = new Audio(`data:audio/mpeg;base64,${data.audioBase64}`);
          currentAudioRef.current = audio;
          audio.play().catch(console.warn);
        } else if ("speechSynthesis" in window) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(data.triage.survival_speech_message);
          utterance.rate = 0.95; // Calm and unhurried
          utterance.pitch = 1.0;
          window.speechSynthesis.speak(utterance);
        }

        // Pass extracted fields to auto-fill form
        onTriageComplete(data.incident, text);
      }
    } catch (err) {
      console.error("Voice triage failed:", err);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-700/80 rounded-2xl p-6 text-white shadow-xl mb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="text-xl">🎙️</span>
          <div>
            <h3 className="font-extrabold text-base text-slate-100 flex items-center gap-2">
              Adaptive Voice Distress Intake
              <span className="text-[11px] bg-indigo-900/60 text-indigo-300 border border-indigo-700 px-2 py-0.5 rounded-full font-semibold">
                ElevenLabs + Gemini
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              Evaluates survivor vocal distress, guides calming breathing, and auto-populates incident details.
            </p>
          </div>
        </div>

        {voiceProvider === "elevenlabs" ? (
          <span className="text-[11px] bg-emerald-950 border border-emerald-700 text-emerald-300 px-2.5 py-1 rounded-full font-bold">
            ✓ ElevenLabs High-Fidelity Active
          </span>
        ) : (
          <span className="text-[11px] bg-slate-800 border border-slate-700 text-slate-300 px-2.5 py-1 rounded-full font-medium">
            TTS Provider: {voiceProvider === "browser" ? "Browser Audio" : "Voice Ready"}
          </span>
        )}
      </div>

      {/* Main Microphone Interaction */}
      <div className="my-5 flex flex-col items-center justify-center">
        <button
          type="button"
          onClick={toggleRecording}
          disabled={processing}
          className={`w-20 h-20 rounded-full flex items-center justify-center transition-all transform active:scale-95 shadow-xl ${
            isRecording
              ? "bg-rose-600 animate-pulse ring-8 ring-rose-500/30 scale-105"
              : "bg-blue-600 hover:bg-blue-500"
          }`}
          title={isRecording ? "Click to stop recording" : "Click to speak your situation"}
        >
          <span className="text-2xl">{isRecording ? "⏹️" : "🎙️"}</span>
        </button>

        <span className="text-xs font-semibold mt-2.5 text-slate-300">
          {isRecording
            ? "Listening to distress call... Click to finish."
            : speechSupported
            ? "Click microphone to speak your situation"
            : "Microphone not supported in this browser; select a sample below"}
        </span>
      </div>

      {/* Spoken Text Transcript or Manual Text */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Survivor Voice Input:</span>
          {transcript && (
            <button
              type="button"
              onClick={() => setTranscript("")}
              className="text-slate-400 hover:text-slate-200 underline"
            >
              Clear
            </button>
          )}
        </div>
        <textarea
          value={transcript}
          onChange={(e) => setTranscript(e.target.value)}
          placeholder="Speak into microphone or type here (e.g. 'I can't breathe, water is rising rapidly near sector 5...')"
          rows={3}
          className="w-full bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {/* One-Click Voice Scenario Chips */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-slate-400 mr-1 font-medium">Test Vocal Scenarios:</span>
        {SAMPLE_VOICE_PROMPTS.map((sample, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => {
              setTranscript(sample.text);
              handleProcessVoice(sample.text);
            }}
            className="text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-2.5 py-1 rounded-lg transition"
          >
            {sample.label}
          </button>
        ))}
      </div>

      {/* Submit Voice Distress Button */}
      {transcript && !processing && !dispatcherMessage && (
        <button
          type="button"
          onClick={() => handleProcessVoice()}
          className="w-full mt-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-xl transition text-sm flex items-center justify-center gap-2 shadow-md"
        >
          <span>🧠 Analyze Urgency & Deliver Calming Response</span>
          <span>→</span>
        </button>
      )}

      {/* Processing State */}
      {processing && (
        <div className="mt-4 p-4 text-center text-sm text-slate-300 flex items-center justify-center gap-3 bg-slate-950/50 rounded-xl border border-slate-800">
          <span className="w-4 h-4 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
          <span>Analyzing emotional distress, tuning voice stability, and synthesizing response...</span>
        </div>
      )}

      {/* Adaptive Dispatcher Voice Response Card */}
      {dispatcherMessage && (
        <div className="mt-5 p-4 bg-emerald-950/40 border border-emerald-700/60 rounded-xl space-y-2.5 animate-fadeIn">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
              <span>🔊</span> Dispatcher Survival Guidance (Spoken)
            </span>
            <div className="flex items-center gap-2">
              {distressTag && (
                <span className="text-[11px] bg-rose-950 border border-rose-700 text-rose-300 px-2 py-0.5 rounded-full font-bold">
                  {distressTag.replace("_", " ")}
                </span>
              )}
              {urgencyTag && (
                <span className="text-[11px] bg-amber-950 border border-amber-700 text-amber-300 px-2 py-0.5 rounded-full font-bold">
                  Urgency: {urgencyTag}
                </span>
              )}
            </div>
          </div>

          <p className="text-sm text-slate-100 font-medium italic leading-relaxed bg-black/20 p-3 rounded-lg border border-emerald-900/40">
            "{dispatcherMessage}"
          </p>

          <div className="flex items-center justify-between text-xs text-emerald-400 font-medium pt-1">
            <span>✓ Incident fields auto-filled below. Review and launch rescue agent.</span>
            <button
              type="button"
              onClick={() => {
                if (currentAudioRef.current) {
                  currentAudioRef.current.currentTime = 0;
                  currentAudioRef.current.play();
                } else if ("speechSynthesis" in window) {
                  const utterance = new SpeechSynthesisUtterance(dispatcherMessage);
                  utterance.rate = 0.95;
                  window.speechSynthesis.speak(utterance);
                }
              }}
              className="hover:underline flex items-center gap-1 font-bold"
            >
              <span>🔁 Replay Voice Guidance</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
