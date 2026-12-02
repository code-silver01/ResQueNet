"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import ThemeToggle from "./ThemeToggle";

interface AuthUser {
  userId: string;
  username: string;
  role: "citizen" | "ngo" | "district";
  ngoId: string | null;
  displayName: string;
}

export default function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/auth/me?path=${encodeURIComponent(pathname || "/")}`)
      .then((r) => r.json())
      .then((d) => {
        if (active && d.authenticated && d.user) {
          setUser(d.user);
        } else if (active) {
          setUser(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: user?.role }),
    });
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  const links =
    user?.role === "ngo"
      ? [
          { href: "/ngo", label: `🚤 NGO Queue (${user.ngoId || "NGO"})` },
          { href: "/portals/ngo-response", label: "🌐 Response Portal" },
          { href: "/observability", label: "📈 Observability" },
        ]
      : user?.role === "district"
      ? [
          { href: "/district", label: "🏛️ District Escalations" },
          { href: "/demo", label: "🎛️ Demo Control" },
          { href: "/observability", label: "📈 Observability" },
          { href: "/portals/admin", label: "🛡️ Admin Portal" },
        ]
      : [
          { href: "/citizen", label: "🆘 Citizen Home" },
          { href: "/report", label: "🚨 Report Incident" },
          { href: "/dashboard", label: "📊 Incident Dashboard" },
          { href: "/observability", label: "📈 Observability" },
          { href: "/find", label: "🔍 Find a Person" },
          { href: "/portals/rescue", label: "🌐 Demo Portals" },
        ];

  return (
    <header className="border-b border-[#151b5b]/15 dark:border-slate-800 bg-[#FFF8F2]/90 dark:bg-[#0D121F]/95 backdrop-blur-md sticky top-[41px] z-40 shadow-2xs transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <svg viewBox="0 0 36 36" className="w-8 h-8 shrink-0 transition-transform duration-500 group-hover:-rotate-12" aria-hidden="true">
            <circle cx="16" cy="18" r="10.5" fill="none" stroke="#ff5a1f" strokeWidth="5.5" />
            <circle cx="20.5" cy="15" r="10.5" fill="none" stroke="#2c4be0" strokeWidth="5.5" />
          </svg>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-black text-[#151b5b] dark:text-white text-lg tracking-tight">
                RESQNET
              </span>
              <span className="bg-[#FCECE0] dark:bg-slate-800 text-[#151b5b] dark:text-slate-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-[#151b5b]/15 dark:border-slate-700 uppercase">
                SUPERVISED AGENT
              </span>
            </div>
            <span className="text-[11px] text-[#5E6391] dark:text-slate-400 hidden sm:block">
              Browser-Agent Disaster Rescue Coordination
            </span>
          </div>
        </Link>

        {/* Links + Auth + Theme Toggle */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <nav className="flex flex-wrap items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-semibold">
            {links.map((link) => {
              const isActive =
                pathname === link.href || (link.href !== "/" && pathname.startsWith(link.href));
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3 py-1.5 rounded-xl transition-all duration-150 text-xs sm:text-sm ${
                    isActive
                      ? "bg-[#151b5b] dark:bg-blue-600 text-white shadow-2xs font-bold"
                      : "text-[#3A4072] dark:text-slate-300 hover:text-[#151b5b] dark:hover:text-white hover:bg-[#FCECE0] dark:hover:bg-slate-800"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 pl-2 border-l border-[#151b5b]/15 dark:border-slate-800">
            {user ? (
              <>
                <span className="text-[11px] font-bold uppercase px-2.5 py-1 rounded-full bg-[#E8EDFF] dark:bg-blue-950/60 text-[#2c4be0] dark:text-blue-300 border border-[#2c4be0]/25 dark:border-blue-800">
                  {user.ngoId || user.role}
                </span>
                <Link
                  href="/login"
                  target="_blank"
                  className="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-[#FCECE0] dark:bg-slate-800 hover:bg-[#E8EDFF] dark:hover:bg-blue-950/60 text-[#151b5b] dark:text-slate-200 border border-[#151b5b]/15 dark:border-slate-700 transition"
                  title="Open another role login in a new tab"
                >
                  + Role Tab
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-bold px-2.5 py-1.5 rounded-xl bg-[#FCECE0] dark:bg-slate-800 hover:bg-[#FFE4D9] dark:hover:bg-rose-950/60 text-[#151b5b] dark:text-slate-200 hover:text-[#C93B08] dark:hover:text-rose-300 border border-[#151b5b]/15 dark:border-slate-700 transition"
                >
                  Logout
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="text-xs font-bold px-3.5 py-1.5 rounded-xl bg-[#ff5a1f] hover:bg-[#e54810] dark:bg-blue-600 dark:hover:bg-blue-700 text-white transition shadow-2xs"
              >
                Login
              </Link>
            )}
            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
}
