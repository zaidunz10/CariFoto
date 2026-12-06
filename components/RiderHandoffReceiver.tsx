"use client";

import { useEffect } from "react";
import { importRiderHandoffFromLocation } from "@/lib/chat";

// Adopts a chat identity carried over from the old domain on pages that don't
// mount the live chat widget (the widget imports it itself, earlier).
export default function RiderHandoffReceiver() {
  useEffect(() => {
    importRiderHandoffFromLocation();
  }, []);
  return null;
}
