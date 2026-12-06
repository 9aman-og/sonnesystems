"use strict";
importScripts("../../js/workspace-cache.js?v=1");

cacheWorkspace({
  name: "altpsi-aero-workspace-1",
  owns: /^altpsi-aero-(?:workspace-|clean-room-)/,
  pages: {
    "./": "./index.html",
    "./index.html": "./index.html",
    "./privacy.html": "./privacy.html",
  },
  assets: [
    "./manifest.webmanifest",
    "./legal.css?v=2",
    "./cloud.js?v=aero-clean-3",
    "./aero-eval.js?v=aero-clean-3",
    "./aero-core.js?v=aero-clean-3",
    "./aero-harness.js?v=aero-clean-3",
    "./aero-knowledge.js?v=aero-clean-3",
    "../assets/aero_logo.svg",
    "../app-next/brand-mark.svg",
    "../app-next/brand-maskable.svg",
    "../app-next/styles.css?v=clean-room-3",
    "../app-next/core/attention.js?v=aero-clean-3",
    "../app-next/core/store.js?v=aero-clean-3",
    "../app-next/core/aero.js?v=aero-clean-3",
    "../app-next/ui/views.js?v=workspace-1",
    "../app-next/app.js?v=workspace-1",
    "../../css/workspace.css?v=1",
  ],
  refresh: ["./supabase-config.js?v=aero-clean-3"],
});
