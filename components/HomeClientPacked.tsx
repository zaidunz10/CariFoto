"use client";

import { useMemo, type ComponentProps } from "react";
import HomeClient from "@/components/HomeClient";
import { unpackSessions, type PackedSessions } from "@/lib/session-pack";

type HomeClientProps = ComponentProps<typeof HomeClient>;

/** HomeClient dengan daftar sesi ringkas dari server (lihat lib/session-pack.ts). */
export default function HomeClientPacked({
  packedSessions,
  ...props
}: Omit<HomeClientProps, "initialSessions"> & { packedSessions: PackedSessions }) {
  const initialSessions = useMemo(() => unpackSessions(packedSessions), [packedSessions]);
  return <HomeClient initialSessions={initialSessions} {...props} />;
}
