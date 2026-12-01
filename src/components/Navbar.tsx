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
        ]
      : user?.role === "district"
      ? [
          { href: "/district", label: "🏛️ District Escalations" },
          { href: "/demo", label: "🎛️ Demo Control" },
          { href: "/portals/admin", label: "🛡️ Admin Portal" },
        ]
      : [
          { href: "/citizen", label: "🆘 Citizen Home" },
          { href: "/report", label: "🚨 Report Incident" },
          { href: "/dashboard", label: "📊 Incident Dashboard" },
          { href: "/find", label: "🔍 Find a Person" },
          { href: "/portals/rescue", label: "🌐 Demo Portals" },
        ];

  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0D121F]/95 backdrop-blur-md sticky top-[41px] z-40 shadow-2xs transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Brand */}
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shadow-xs">
            RQ
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-slate-900 dark:text-white text-lg tracking-tight">
                RESQNET
              </span>
              <span className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 uppercase">
                SUPERVISED AGENT
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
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
                      ? "bg-slate-900 dark:bg-blue-600 text-white shadow-2xs font-bold"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
            {user ? (
              <>
                <span className="text-[11px] font-bold uppercase px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  {user.ngoId || user.role}
                </span>
                <Link
                  href="/login"
                  target="_blank"
                  className="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition"
                  title="Open another role login in a new tab"
                >
                  + Role Tab
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-xs font-bold px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-300 border border-slate-200 dark:border-slate-700 transition"
                >
                  Logout
                </button>
              </>
            ) : (
              <Link
                href="/login"
                className="text-xs font-bold px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition"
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
