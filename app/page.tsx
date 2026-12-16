"use client";

import dynamic from "next/dynamic";

// The app reads localStorage on first render, so render it on the client only.
const PauseApp = dynamic(() => import("./PauseApp"), {
  ssr: false,
  loading: () => <div className="min-h-screen" />,
});

export default function Page() {
  return <PauseApp />;
}
