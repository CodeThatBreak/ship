"use client";
import { JsonViewer } from "@usefy/json-viewer";
import { JSON_VIEWER_STYLES } from "../constants/jsonViewerStyles";
import type { ArtifactPayload } from "../types/artifactPayload";

/** Interactive, theme-aware JSON preview with search and virtualized navigation. */
export const JsonArtifact = ({ artifact }: { artifact: ArtifactPayload }) => (
  <JsonViewer
    json={artifact.content}
    theme="dark"
    height="min(32rem, 55vh)"
    defaultExpandDepth={2}
    pathFormat="pointer"
    aria-label="JSON artifact"
    className="devflow-json-viewer"
    style={JSON_VIEWER_STYLES}
  />
);
