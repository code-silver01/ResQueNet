"use client";

import React, { useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";

function NgoResponseFormInner() {
  const searchParams = useSearchParams();
  const initialRq = searchParams.get("rq_id") || "";

  const [form, setForm] = useState({
    request_id: initialRq,
    assigned_worker: "",
    matched_resource: "",
    incident_summary: "",
    emergency_category: "water_rescue",
    eta: "12 mins",
    notes: "",
  });

  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ ref: string; message: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/portals/ngo-response", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.success && data.ref) {
        setConfirmation({ ref: data.ref, message: data.message });
      } else {
        setErrorMsg(data.error || "Submission rejected by portal");
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Network error submitting NGO response");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-6">
        <div className="inline-block bg-purple-100 text-purple-800 font-bold text-xs px-2.5 py-0.5 rounded uppercase tracking-wider mb-1">
          SIMULATED PORTAL • NGO RESPONSE DISPATCH TARGET
        </div>
        <h1 className="text-2xl font-bold text-slate-900">
          NGO Field Response & Deployment Portal
        </h1>
        <p className="text-sm text-slate-600">
          Simulated external NGO response portal operated by the supervised Playwright worker.
        </p>
      </div>

      {confirmation ? (
        <div
          id="ngo-confirmation-message"
          className="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-6 text-center shadow-md my-4"
        >
          <div className="text-4xl mb-2">✅</div>
          <h2 className="text-xl font-bold text-emerald-900">NGO Response Form Recorded</h2>
          <p className="text-emerald-800 font-mono font-semibold text-lg mt-2">
            Portal Reference:{" "}
            <span id="ngo-confirmation-ref" className="bg-emerald-200 px-2.5 py-1 rounded">
              {confirmation.ref}
            </span>
          </p>
          <p className="text-sm text-emerald-700 mt-2">{confirmation.message}</p>
          <p className="text-xs text-slate-500 mt-4">
            SIMULATED PORTAL RECORD • RESQNET does not dispatch physical emergency assets.
          </p>
        </div>
      ) : (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4"
        >
          {errorMsg && (
            <div className="bg-rose-50 border border-rose-300 text-rose-800 p-3 rounded-lg text-sm font-medium">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ngo_request_id" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Request ID
              </label>
              <input
                id="ngo_request_id"
                name="request_id"
                type="text"
                required
                value={form.request_id}
                onChange={(e) => setForm({ ...form, request_id: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono font-bold"
                placeholder="RQ-1234"
              />
            </div>
            <div>
              <label htmlFor="ngo_assigned_worker" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Assigned Worker
              </label>
              <input
                id="ngo_assigned_worker"
                name="assigned_worker"
                type="text"
                required
                value={form.assigned_worker}
                onChange={(e) => setForm({ ...form, assigned_worker: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                placeholder="Worker Name (NGO1)"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ngo_matched_resource" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Matched Resource (Rule-Based Score)
              </label>
              <input
                id="ngo_matched_resource"
                name="matched_resource"
                type="text"
                value={form.matched_resource}
                onChange={(e) => setForm({ ...form, matched_resource: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm font-semibold"
                placeholder="Matched unit & accessibility check"
              />
            </div>
            <div>
              <label htmlFor="ngo_incident_summary" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Reported Location & Headcount
              </label>
              <input
                id="ngo_incident_summary"
                name="incident_summary"
                type="text"
                value={form.incident_summary}
                onChange={(e) => setForm({ ...form, incident_summary: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                placeholder="Reported location & people count"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ngo_emergency_category" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Emergency Category
              </label>
              <select
                id="ngo_emergency_category"
                name="emergency_category"
                value={form.emergency_category}
                onChange={(e) => setForm({ ...form, emergency_category: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              >
                <option value="water_rescue">Water / Boat Rescue</option>
                <option value="medical">Medical Trauma / Ambulance</option>
                <option value="shelter">Accessible Shelter Evacuation</option>
                <option value="general">General Rescue Support</option>
              </select>
            </div>
            <div>
              <label htmlFor="ngo_eta" className="block text-xs font-bold uppercase text-slate-700 mb-1">
                Estimated Time of Arrival (ETA)
              </label>
              <input
                id="ngo_eta"
                name="eta"
                type="text"
                required
                value={form.eta}
                onChange={(e) => setForm({ ...form, eta: e.target.value })}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
                placeholder="12 mins"
              />
            </div>
          </div>

          <div>
            <label htmlFor="ngo_notes" className="block text-xs font-bold uppercase text-slate-700 mb-1">
              Operational & Medical Notes
            </label>
            <textarea
              id="ngo_notes"
              name="notes"
              rows={4}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              placeholder="Location, headcount, wheelchair needs, consented medical handover summary..."
            />
          </div>

          <button
            id="submit-ngo-response-btn"
            type="submit"
            disabled={submitting}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 px-4 rounded-xl shadow transition text-base disabled:opacity-50"
          >
            {submitting ? "Submitting NGO Response..." : "Submit NGO Response Form"}
          </button>
        </form>
      )}
    </div>
  );
}

export default function NgoResponsePortalPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-slate-500">Loading SIMULATED NGO response portal...</div>}>
      <NgoResponseFormInner />
    </Suspense>
  );
}
