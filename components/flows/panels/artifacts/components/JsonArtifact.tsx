"use client";
import { JsonViewer } from "@/modules/jsonViewer/components/JsonViewer";
import type { ArtifactPayload } from "../types/artifactPayload";

/** Interactive, theme-aware JSON preview with search and virtualized navigation. */
export const JsonArtifact = ({ artifact }: { artifact: ArtifactPayload }) => (
  <JsonViewer
    json={artifact.content}
    height="min(32rem, 55vh)"
    defaultExpandDepth={2}
    aria-label="JSON artifact"
  />
);
