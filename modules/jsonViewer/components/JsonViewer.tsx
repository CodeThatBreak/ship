"use client";

import { JsonViewer as UsefyJsonViewer, type JsonViewerProps as UsefyJsonViewerProps } from "@usefy/json-viewer";
import { cn } from "cn";
import { JSON_VIEWER_STYLES } from "../constants/jsonViewerStyles";

type JsonViewerProps = Omit<
  UsefyJsonViewerProps,
  "theme" | "pathFormat" | "style" | "className"
> & {
  className?: string;
};

/** Shared DevFlow JSON viewer with consistent theme tokens and base styling. */
export function JsonViewer({ className, ...props }: JsonViewerProps) {
  return (
    <UsefyJsonViewer
      {...props}
      theme="dark"
      pathFormat="pointer"
      className={cn("devflow-json-viewer", className)}
      style={JSON_VIEWER_STYLES}
    />
  );
}
