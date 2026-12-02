import { NextRequest, NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { ElevenLabsClient } from "elevenlabs";
import { withMetrics } from "@/lib/observability/instrumentation";

export const dynamic = "force-dynamic";

async function handlePOST(req: NextRequest) {
  try {
    const { transcript } = await req.json();

    if (!transcript || typeof transcript !== "string" || transcript.trim().length === 0) {
      return NextResponse.json({ error: "Transcript is empty" }, { status: 400 });
    }

    const cleanTranscript = transcript.trim();

    // ─────────────────────────────────────────────────────────────
    // 1. GEMINI EMOTIONAL TRIAGE & INCIDENT EXTRACTION
    // ─────────────────────────────────────────────────────────────
    let triageData: {
      distress_state: string;
      urgency_level: string;
      survival_speech_message: string;
      voice_stability: number;
      extracted_incident: {
        incident_type: string;
        people_count: number;
        location_text: string;
        needs: string[];
        mobility_assistance_count: number;
        injuries_text: string;
        hazards: string;
      };
    };

    const apiKey = process.env.GEMINI_API_KEY;

    if (apiKey && apiKey.length > 5) {
      try {
        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({
          model: "gemini-1.5-flash",
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.2,
          },
        });

        const prompt = `
You are an expert emergency medical and disaster triage dispatcher listening to a survivor's voice distress call.
Survivor transcript: "${cleanTranscript}"

Analyze their vocal signals, distress level, and factual incident needs.
Respond with strict JSON matching this exact schema:
{
  "distress_state": "SEVERE_PANIC" | "PANTING_SHOCK" | "CRITICAL_INJURY" | "DISTRESSED_CALM",
  "urgency_level": "CRITICAL" | "HIGH" | "MEDIUM",
  "survival_speech_message": "A direct, 2-3 sentence spoken response from an emergency dispatcher directly to this survivor. If they sound breathless, panting, or panicking, explicitly guide their breathing ('I hear you. Take a slow, deep breath with me right now. You are doing well.'). Give clear immediate safety guidance (e.g. keep head elevated, stay together, avoid fast water). State: 'I am logging your coordinates and locating available rescue teams right now. If your phone can place a direct call, dial 112 immediately.' NEVER say 'rescue is already there' or 'boat is at your door'.",
  "voice_stability": 0.88,
  "extracted_incident": {
    "incident_type": "flood" | "medical" | "fire" | "earthquake" | "other",
    "people_count": 1,
    "location_text": "extracted landmark or approximate area",
    "needs": ["water_rescue", "medical", "mobility_assistance", "shelter"],
    "mobility_assistance_count": 0,
    "injuries_text": "injuries described",
    "hazards": "hazards described"
  }
}
`;

        const result = await model.generateContent(prompt);
        triageData = JSON.parse(result.response.text());
      } catch (geminiErr) {
        console.warn("Gemini triage failed, using heuristic fallback:", geminiErr);
        triageData = heuristicVoiceTriage(cleanTranscript);
      }
    } else {
      triageData = heuristicVoiceTriage(cleanTranscript);
    }

    // ─────────────────────────────────────────────────────────────
    // 2. ELEVENLABS ADAPTIVE AUDIO SYNTHESIS
    // ─────────────────────────────────────────────────────────────
    let audioBase64: string | null = null;
    let voiceProvider = "none";
    const elevenLabsKey = process.env.ELEVENLABS_API_KEY;

    if (elevenLabsKey && elevenLabsKey.trim().length > 10 && !elevenLabsKey.includes("your_")) {
      try {
        const client = new ElevenLabsClient({ apiKey: elevenLabsKey });
        const voiceId = process.env.ELEVENLABS_VOICE_ID || "21m00Tcm4TlvDq8ikWAM"; // Rachel: clear, empathetic

        // Use turbo model for low latency
        const audioStream = await client.textToSpeech.convert(voiceId, {
          text: triageData.survival_speech_message,
          model_id: "eleven_turbo_v2_5",
          voice_settings: {
            stability: triageData.voice_stability || 0.85,
            similarity_boost: 0.85,
            style: 0.15,
            use_speaker_boost: true,
          },
        });

        const chunks: Uint8Array[] = [];
        for await (const chunk of audioStream) {
          chunks.push(chunk);
        }
        audioBase64 = Buffer.concat(chunks).toString("base64");
        voiceProvider = "elevenlabs";
      } catch (elevenErr: any) {
        console.error("ElevenLabs synthesis error:", elevenErr?.message || elevenErr);
      }
    }

    return NextResponse.json({
      success: true,
      triage: {
        distress_state: triageData.distress_state,
        urgency_level: triageData.urgency_level,
        survival_speech_message: triageData.survival_speech_message,
      },
      incident: triageData.extracted_incident,
      audioBase64,
      voiceProvider,
    });
  } catch (error: any) {
    console.error("Voice triage handler error:", error);
    return NextResponse.json(
      { error: error?.message || "Internal server error during voice triage" },
      { status: 500 }
    );
  }
}

// Deterministic heuristic fallback if Gemini is offline
function heuristicVoiceTriage(text: string) {
  const lower = text.toLowerCase();

  // 1. Distress Detection
  const isDrowning = lower.includes("drown") || lower.includes("under water") || lower.includes("sinking") || lower.includes("swallowed water");
  const isPantingOrPanic =
    isDrowning ||
    lower.includes("can't breathe") ||
    lower.includes("cannot breathe") ||
    lower.includes("panting") ||
    lower.includes("panic") ||
    lower.includes("scared") ||
    lower.includes("terrified") ||
    lower.includes("please help") ||
    lower.includes("hurry") ||
    lower.includes("trapped");

  const isMedical =
    lower.includes("injur") ||
    lower.includes("bleed") ||
    lower.includes("head") ||
    lower.includes("pain") ||
    lower.includes("unconscious") ||
    lower.includes("medical") ||
    lower.includes("heart") ||
    lower.includes("broken") ||
    lower.includes("fracture");

  const isMobility =
    lower.includes("cannot walk") ||
    lower.includes("can't walk") ||
    lower.includes("wheelchair") ||
    lower.includes("elderly") ||
    lower.includes("bedridden") ||
    lower.includes("stretcher");

  const distress_state = isDrowning
    ? "DROWNING_EMERGENCY"
    : isPantingOrPanic
    ? "PANTING_SHOCK"
    : isMedical
    ? "CRITICAL_INJURY"
    : "DISTRESSED_CALM";

  // 2. Adaptive Spoken Guidance (Empathy & De-escalation)
  let survival_speech_message = "";
  if (isDrowning) {
    survival_speech_message =
      "I hear you. Focus on staying afloat: tilt your head back, keep your chin up, and tread water gently to conserve your energy. Look for any debris, floating objects, or high ground to grasp. We are locating emergency water rescue right now. If your phone can place a direct call, dial 112 immediately.";
  } else if (isPantingOrPanic) {
    survival_speech_message =
      "I hear you. Take a slow, deep breath with me right now. You are doing well. Stay where you are, keep your head elevated, and stay with your group. We are logging your coordinates and locating available rescue teams right now. If your phone can place a direct call, dial 112 immediately.";
  } else if (isMedical) {
    survival_speech_message =
      "Stay calm and keep the injured person warm and completely still. If there is bleeding, apply firm direct pressure with a clean cloth. We are preparing a structured rescue request for your party. If you are able to make a direct voice call, call 112 immediately.";
  } else {
    survival_speech_message =
      "Your distress report is received. We are identifying nearest emergency shelters and rescue units. Keep your device battery preserved. Call 112 for direct dispatch.";
  }

  // 3. Dynamic Headcount Parsing
  let people_count = 1;
  const numMatch = text.match(/(\d+)\s*(?:people|persons|family members|trapped|stranded|of us)/i);
  if (numMatch) {
    people_count = Math.max(1, parseInt(numMatch[1], 10));
  } else if (lower.includes("with three other") || lower.includes("with 3 other") || lower.includes("four people") || lower.includes("4 people")) {
    people_count = 4;
  } else if (lower.includes("with two other") || lower.includes("with 2 other") || lower.includes("three people") || lower.includes("3 people")) {
    people_count = 3;
  } else if (lower.includes("with one other") || lower.includes("two people") || lower.includes("2 people") || lower.includes("me and my")) {
    people_count = 2;
  } else if (lower.includes("alone") || lower.includes("just me") || lower.includes("i'm") || lower.includes("i am")) {
    people_count = 1;
  }

  // 4. Dynamic Needs
  const needs: string[] = [];
  if (lower.includes("flood") || lower.includes("water") || lower.includes("boat") || isDrowning) {
    needs.push("water_rescue");
  }
  if (isMedical) needs.push("medical");
  if (isMobility) needs.push("mobility_assistance");
  if (lower.includes("shelter") || lower.includes("camp") || lower.includes("dry place") || lower.includes("stay")) {
    needs.push("shelter");
  }
  if (lower.includes("food") || lower.includes("water to drink") || lower.includes("hungry") || lower.includes("rations")) {
    needs.push("food_water");
  }
  if (needs.length === 0) needs.push("water_rescue");

  // 5. Dynamic Location Parsing
  let location_text = "Location to be confirmed via caller GPS";
  const locMatch = text.match(/(?:near|at|around|on|in|opposite|beside)\s+([^,.]+)/i);
  if (locMatch && locMatch[1]) {
    location_text = locMatch[1].trim();
  }

  // 6. Dynamic Injuries & Hazards
  let injuries_text = "";
  if (isDrowning) {
    injuries_text = "Acute drowning risk; caller submerged in water, immediate flotation assistance needed.";
  } else if (isMobility) {
    injuries_text = "Non-ambulatory survivor; requires stretcher or wheelchair evacuation.";
  } else if (isMedical) {
    injuries_text = "Physical injury / medical distress reported by caller.";
  }

  let hazards = "Immediate environmental disaster hazards";
  if (isDrowning) {
    hazards = "Immediate deep water drowning risk, strong currents.";
  } else if (lower.includes("flood") || lower.includes("water")) {
    hazards = "Active rising floodwaters, submerged roadway.";
  } else if (lower.includes("fire")) {
    hazards = "Active fire, toxic smoke inhalation.";
  } else if (lower.includes("collapse") || lower.includes("rubble")) {
    hazards = "Structural collapse, pinned debris hazard.";
  }

  return {
    distress_state,
    urgency_level: isDrowning || isPantingOrPanic || isMedical ? "CRITICAL" : "HIGH",
    survival_speech_message,
    voice_stability: isDrowning || isPantingOrPanic ? 0.90 : 0.85,
    extracted_incident: {
      incident_type: lower.includes("flood") || lower.includes("water") || isDrowning ? "flood" : "other",
      people_count,
      location_text,
      needs,
      mobility_assistance_count: isMobility ? 1 : 0,
      injuries_text,
      hazards,
    },
  };
}

export const POST = withMetrics("/api/voice/triage-and-speak", handlePOST);
