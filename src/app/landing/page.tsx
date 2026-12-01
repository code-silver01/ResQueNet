import { redirect } from "next/navigation";
import { LANDING_PATH } from "@/components/landing/constants";

export default function LandingRedirectPage() {
  redirect(LANDING_PATH);
}
