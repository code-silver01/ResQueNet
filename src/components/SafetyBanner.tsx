import React from "react";

export default function SafetyBanner() {
  return (
    <div className="bg-[#ffc93c] dark:bg-[#EA4335] text-[#151b5b] dark:text-white font-bold py-2.5 px-4 text-center text-xs sm:text-sm shadow-xs sticky top-0 z-50 flex items-center justify-center gap-2 tracking-[0.03em] border-b-2 border-[#151b5b] dark:border-red-700">
      <span className="text-base">🚨</span>
      <span>IN AN EMERGENCY CALL 112 / LOCAL DISASTER HELPLINE FIRST. RESQNET DOES NOT DISPATCH RESCUE.</span>
    </div>
  );
}
