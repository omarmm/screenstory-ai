import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { open as openDirectoryDialog } from "@tauri-apps/plugin-dialog";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args), convertFileSrc: (path: string) => "asset://localhost/" + path }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn().mockResolvedValue(() => undefined) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn().mockResolvedValue("/mnt/data/Screenstory") }));

const appInfo = { name: "Screenstory", version: "0.2.0", runtime: "Tauri" };
const report = { dependencies: [
  { id: "ffmpeg", feature: "FFmpeg and FFprobe · recording and video analysis", status: "available", version: "ffmpeg version 6.1.1", impact: "Recording and video analysis are available.", packages: [], canInstall: false, remediation: null },
  { id: "ffmpeg-export", feature: "MP4 export · H.264 and AAC encoders", status: "available", version: "libx264 and AAC", impact: "MP4 video and audio encoders are available.", packages: [], canInstall: false, remediation: null },
  { id: "zoom-effects", feature: "Zoom effects · FFmpeg zoompan filter", status: "available", version: "zoompan", impact: "Zoompan is available.", packages: [], canInstall: false, remediation: null },
  { id: "caption-rendering", feature: "Caption rendering · FFmpeg ASS/libass filter", status: "available", version: "ass/libass", impact: "Caption rendering is available.", packages: [], canInstall: false, remediation: null },
  { id: "caption-fonts", feature: "Caption fonts · Noto Sans and Noto Sans Arabic", status: "available", version: "Noto fonts", impact: "Caption fonts are available.", packages: [], canInstall: false, remediation: null },
  { id: "arabic-shaping", feature: "Arabic caption shaping · HarfBuzz/libass", status: "available", version: "complex", impact: "Arabic shaping is available.", packages: [], canInstall: false, remediation: null },
  { id: "wayland-capture", feature: "Wayland capture · XDG Desktop Portal and PipeWire", status: "available", version: "X11", impact: "X11 session active.", packages: [], canInstall: false, remediation: null },
] };
const media = { recordingId: "recording-1", path: "/home/test/Videos/Screenstory/Projects/p12345-123/recordings/recording-1.mp4", width: 1920, height: 1080, durationMs: 12000, frameRate: 30, hasAudio: true };
const project = { id: "p12345-123", name: "Demo project", createdAt: "1730000000000", updatedAt: "1730000000000", recordingsCount: 1 };
const recording = { id: "recording-1", fileName: "recording-1.mp4", createdAt: "1730000000000", durationSeconds: 12, captureSourceName: "Entire desktop", hasTimeline: true };
const captureSource = { id: "capture-test-display", name: "Entire desktop · 1920 × 1080", sourceType: "display", backend: "x11", width: 1920, height: 1080, isAvailable: true, isMinimized: false, appHint: null };
const timeline = {
  schemaVersion: 3, timelineId: "t12345-77", recordingId: "recording-1",
  sourceFileName: "recording-1.mp4", sourceDurationMs: 12000, sourceAnalysisRunId: "a12345-77",
  revision: 1, createdAtMs: 100, updatedAtMs: 100, status: "draft", language: "en",
  frameRateNum: 30, frameRateDen: 1, captionGenerationVersion: 1,
  videoTrack: [{ kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: 360 }],
  steps: [{
    id: "step-1", title: "Open settings", description: "Open the settings page.",
    startMs: 0, endMs: 1000, origin: "ai", evidenceFrameIds: ["frame-000"],
    confidence: 0.9, evidenceKind: "observed",
  }],
  zoomSegments: [{
    id: "zoom-1", startMs: 1000, endMs: 2500, x: 0.2, y: 0.2, width: 0.4, height: 0.4,
    targetScale: 1.5, rationale: "Focus the settings button.", evidenceFrameIds: ["frame-000"],
    origin: "ai", approvalStatus: "pending", transitionDurationMs: 250,
  }],
  annotations: [],
};

function standard(command: string) {
  switch (command) {
    case "get_app_info": return Promise.resolve(appInfo);
    case "get_gemini_key_status": return Promise.resolve({ configured: false });
    case "get_gemini_model_settings": return Promise.resolve({ primaryModel: "gemini-3.6-flash", fallbackModel: "gemini-3.5-flash-lite", automaticFallback: true });
    case "save_gemini_model_settings": return Promise.resolve({ primaryModel: "gemini-3.6-flash", fallbackModel: "gemini-3.5-flash-lite", automaticFallback: true });
    case "check_dependencies": return Promise.resolve(report);
    case "get_recording_status": return Promise.resolve({ isRecording: false, fileName: null, startedAtMs: null, warning: null });
    case "list_capture_sources": return Promise.resolve([captureSource]);
    case "list_projects": return Promise.resolve([]);
    case "get_active_project": return Promise.resolve(null);
    case "list_recordings": return Promise.resolve([]);
    case "get_timeline_for_recording": return Promise.resolve(null);
    case "get_recording_media": return Promise.resolve(media);
    case "get_filmstrip": return Promise.resolve([{ timeMs: 0, path: "/thumbs/thumb-0001.jpg" }, { timeMs: 6000, path: "/thumbs/thumb-0002.jpg" }]);
    case "create_project": return Promise.resolve(project);
    case "open_project": return Promise.resolve(project);
    case "start_recording": return Promise.resolve({ fileName: "recording-1.mp4", startedAtMs: Date.now() });
    case "stop_recording": return Promise.resolve({ id: "recording-1", fileName: "recording-1.mp4", createdAt: "1730000000000", durationSeconds: 12 });
    case "start_render": return Promise.resolve({ runId: "r1730000000000-123", timelineId: timeline.timelineId, timelineRevision: timeline.revision, outputFileName: "Screenstory-tutorial-r1730000000000-123.mp4" });
    case "get_render_status": return Promise.resolve({
      runId: "r1730000000000-123", recordingId: "recording-1", timelineId: timeline.timelineId,
      timelineRevision: timeline.revision, status: "completed", progress: 100,
      outputFileName: "Screenstory-tutorial-r1730000000000-123.mp4",
      outputPath: "/home/test/Videos/Screenstory/Projects/p12345-123/exports/tutorial.mp4",
      outputSizeBytes: 2 * 1024 * 1024, durationSeconds: 12, errorCode: null,
      rendererVersion: "ffmpeg test", hasAudio: true, annotationCount: 1, activeZoomCount: 1,
      width: 1920, height: 1080,
    });
    case "open_export_folder": return Promise.resolve(undefined);
    default: return Promise.reject(new Error("Unexpected command: " + command));
  }
}

function withTimeline(document: object, onSave?: (payload: unknown) => void) {
  invoke.mockImplementation((command: string, payload?: unknown) => {
    if (command === "list_projects") return Promise.resolve([project]);
    if (command === "get_active_project") return Promise.resolve(project);
    if (command === "list_recordings") return Promise.resolve([recording]);
    if (command === "get_timeline_for_recording") return Promise.resolve(document);
    if (command === "save_timeline") { onSave?.(payload); return Promise.resolve({ ...document, revision: 2 }); }
    return standard(command);
  });
}

/** Like withTimeline, but get_render_status/list_render_history return fixed values (or a factory for polling sequences). */
function withTimelineRender(document: object, renderStatus: object | (() => object), history: object[] = []) {
  invoke.mockImplementation((command: string, _payload?: unknown) => {
    if (command === "list_projects") return Promise.resolve([project]);
    if (command === "get_active_project") return Promise.resolve(project);
    if (command === "list_recordings") return Promise.resolve([recording]);
    if (command === "get_timeline_for_recording") return Promise.resolve(document);
    if (command === "save_timeline") return Promise.resolve({ ...document, revision: 2 });
    if (command === "get_render_status") return Promise.resolve(typeof renderStatus === "function" ? (renderStatus as () => object)() : renderStatus);
    if (command === "list_render_history") return Promise.resolve(history);
    return standard(command);
  });
}

const completedRender = {
  runId: "r1730000000000-123", recordingId: "recording-1", timelineId: timeline.timelineId,
  timelineRevision: timeline.revision, status: "completed", progress: 100,
  outputFileName: "Screenstory-tutorial-r1730000000000-123.mp4",
  outputPath: "/home/test/Videos/Screenstory/Projects/p12345-123/exports/tutorial.mp4",
  outputSizeBytes: 2 * 1024 * 1024, durationSeconds: 12, errorCode: null,
  rendererVersion: "ffmpeg test", hasAudio: true, annotationCount: 1, activeZoomCount: 1,
  width: 1920, height: 1080,
};
async function openEditor() {
  const button = await screen.findByRole("button", { name: "Open editor" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await screen.findByRole("region", { name: "Video preview" });
  // The source video appears once its media information has loaded.
  await waitFor(() => expect(document.querySelector("video.preview-video")).not.toBeNull());
}
function selectBlock(name: string | RegExp) {
  fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
}

describe("Screenstory desktop application", () => {
  beforeEach(() => {
    cleanup();
    window.localStorage.clear();
    document.documentElement.dataset.theme = "dark";
    vi.restoreAllMocks();
    invoke.mockReset();
    invoke.mockImplementation((command: string) => standard(command));
  });

  it("explains where new and existing projects are stored and changes only the folder for new projects", async () => {
    const current = {
      path: "/home/test/Videos/Screenstory/Projects", pathAvailable: true, defaultPath: "/home/test/Videos/Screenstory/Projects",
      projectFolders: [{ path: "/home/test/Videos/Screenstory/Projects", projectCount: 2, available: true }],
    };
    vi.mocked(openDirectoryDialog).mockResolvedValue("/mnt/data/Screenstory");
    invoke.mockImplementation((command: string) => {
      if (command === "get_storage_location") return Promise.resolve(current);
      if (command === "set_storage_location") return Promise.resolve({ ...current, path: "/mnt/data/Screenstory" });
      return standard(command);
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Storage location" }));
    expect(await screen.findByText("New projects are saved in")).toBeTruthy();
    expect(screen.getByText("Your existing projects are in")).toBeTruthy();
    expect(screen.getByText("2 projects")).toBeTruthy();
    expect(screen.getByText(/Existing projects are never moved, copied or deleted/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose a different folder…" }));
    await waitFor(() => expect(openDirectoryDialog).toHaveBeenCalled());
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("set_storage_location", { path: "/mnt/data/Screenstory" }));
    expect(await screen.findByText("/mnt/data/Screenstory")).toBeTruthy();
    expect(screen.getByText(/Your existing projects stay where they are/)).toBeTruthy();
    // Existing projects are still listed from their old folder.
    expect(screen.getByText("/home/test/Videos/Screenstory/Projects")).toBeTruthy();
  });

  it("warns when the folder for new projects is not connected", async () => {
    invoke.mockImplementation((command: string) => command === "get_storage_location"
      ? Promise.resolve({ path: "/mnt/data/Screenstory", pathAvailable: false, defaultPath: "/home/test/Videos/Screenstory/Projects", projectFolders: [] })
      : standard(command));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Storage location" }));
    expect(await screen.findByText(/drive may be disconnected/)).toBeTruthy();
  });

  it("keeps projects on a disconnected drive in the list and removes them only from the list on request", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const offline = { ...project, id: "p999-1", name: "Drive project", available: false, location: "/mnt/data/Screenstory/p999-1", recordingsCount: 0 };
    let forgotten = false;
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve(forgotten ? [] : [offline]);
      if (command === "forget_project") { forgotten = true; return Promise.resolve(undefined); }
      return standard(command);
    });
    render(<App />);
    expect(await screen.findByText("Drive project")).toBeTruthy();
    expect(screen.getByText("offline")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete project Drive project" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Remove Drive project from the list" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("forget_project", { projectId: "p999-1" }));
    expect(confirm.mock.calls[0][0]).toMatch(/No files are deleted/);
    expect(await screen.findByText(/No files were deleted/)).toBeTruthy();
    confirm.mockRestore();
  });

  it("installs a missing runtime dependency only when the user invokes recording", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const missingReport = {
      dependencies: report.dependencies.map((dependency) => dependency.id === "ffmpeg"
        ? { ...dependency, status: "missing", version: null, packages: ["ffmpeg"], impact: "Recording is unavailable.", canInstall: true, remediation: "Screenstory can install FFmpeg." }
        : dependency)
    };
    invoke.mockImplementation((command: string) => {
      if (command === "check_dependencies") return Promise.resolve(missingReport);
      if (command === "install_dependency") return Promise.resolve(report);
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      return standard(command);
    });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Demo project" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Install automatically" })).toBeNull();
    expect(invoke).not.toHaveBeenCalledWith("install_dependency", { dependencyId: "ffmpeg" });

    fireEvent.click(await screen.findByRole("button", { name: /Set up & start recording/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("install_dependency", { dependencyId: "ffmpeg" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_recording", { captureSourceId: captureSource.id }));
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: /Stop & save/ })).toBeTruthy();
    confirm.mockRestore();
  });

  it("offers the Walkmark Gemini models and persists their fallback preferences", async () => {
    const fallbackByModel: Record<string, string> = {
      "gemini-3.6-flash": "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite": "gemini-3.6-flash",
      "gemini-3.1-pro-preview": "gemini-3.6-flash",
    };
    invoke.mockImplementation((command: string, args?: unknown) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "get_gemini_model_settings") {
        return Promise.resolve({ primaryModel: "gemini-3.6-flash", fallbackModel: "gemini-3.5-flash-lite", automaticFallback: true });
      }
      if (command === "save_gemini_model_settings") {
        const selected = args as { primaryModel: string; automaticFallback: boolean };
        return Promise.resolve({
          primaryModel: selected.primaryModel,
          fallbackModel: selected.automaticFallback ? fallbackByModel[selected.primaryModel] : null,
          automaticFallback: selected.automaticFallback,
        });
      }
      return standard(command);
    });
    render(<App />);
    const modelSelect = await screen.findByRole("combobox", { name: "Primary Gemini model" });
    expect(screen.getByRole("option", { name: "Gemini 3.6 Flash" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Gemini 3.5 Flash Lite" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Gemini 3.1 Pro Preview — paid API tier" })).toBeTruthy();

    fireEvent.change(modelSelect, { target: { value: "gemini-3.5-flash-lite" } });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("save_gemini_model_settings", {
      primaryModel: "gemini-3.5-flash-lite",
      automaticFallback: true,
    }));
    await waitFor(() => expect((modelSelect as HTMLSelectElement).value).toBe("gemini-3.5-flash-lite"));

    fireEvent.change(modelSelect, { target: { value: "gemini-3.1-pro-preview" } });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("save_gemini_model_settings", {
      primaryModel: "gemini-3.1-pro-preview",
      automaticFallback: true,
    }));

    fireEvent.click(screen.getByRole("checkbox", { name: "Automatically switch models after server errors" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("save_gemini_model_settings", {
      primaryModel: "gemini-3.1-pro-preview",
      automaticFallback: false,
    }));
  });

  it("loads the local workspace and offers project creation", async () => {
    render(<App />);
    expect(await screen.findByText("Create a clear story.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /New project/ })).toBeTruthy();
    expect(await screen.findByText("Native core connected")).toBeTruthy();
  });

  it("creates a project through the native command and opens the new workspace", async () => {
    let created = false;
    invoke.mockImplementation((command: string) => {
      if (command === "create_project") { created = true; return Promise.resolve(project); }
      if (command === "list_projects") return Promise.resolve(created ? [project] : []);
      if (command === "get_active_project") return Promise.resolve(created ? project : null);
      return standard(command);
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /New project/ }));
    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), { target: { value: "Demo project" } });
    fireEvent.click(screen.getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("create_project", { name: "Demo project" }));
    expect(await screen.findByText("Capture your workflow")).toBeTruthy();
  });

  it("starts and stops a recording in an open project", async () => {
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      return standard(command);
    });
    render(<App />);
    expect((await screen.findByLabelText("Capture source") as HTMLSelectElement).value).toBe(captureSource.id);
    fireEvent.click(await screen.findByRole("button", { name: /Start recording/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_recording", { captureSourceId: captureSource.id }));
    expect(await screen.findByRole("button", { name: /Stop & save/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Stop & save/ }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("stop_recording"));
  });

  it("disables minimized windows and allows refreshing capture sources", async () => {
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "list_recordings") return Promise.resolve([recording]);
      if (command === "list_capture_sources") return Promise.resolve([
        captureSource,
        { ...captureSource, id: "capture-minimized-window", name: "Minimized browser", sourceType: "window", isAvailable: false, isMinimized: true },
      ]);
      return standard(command);
    });
    render(<App />);
    const select = await screen.findByLabelText("Capture source") as HTMLSelectElement;
    expect((select.querySelector('option[value="capture-minimized-window"]') as HTMLOptionElement | null)?.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Refresh sources" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("list_capture_sources"));
  });

  it("explains that the editor is available after AI analysis", async () => {
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "list_recordings") return Promise.resolve([{ ...recording, hasTimeline: false }]);
      return standard(command);
    });
    render(<App />);
    expect(await screen.findByText("Not analyzed yet")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open editor" })).toBeNull();
    expect(screen.getByRole("button", { name: "Analyze with AI" })).toBeTruthy();
  });

  it("deletes a recording only after explicit confirmation and refreshes the library", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    let deleted = false;
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "list_recordings") return Promise.resolve(deleted ? [] : [recording]);
      if (command === "delete_recording") { deleted = true; return Promise.resolve(undefined); }
      return standard(command);
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete recording recording-1.mp4" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("delete_recording", { recordingId: "recording-1" }));
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByText("No recordings yet")).toBeTruthy();
    expect(await screen.findByText(/and its managed data were deleted/)).toBeTruthy();
    confirm.mockRestore();
  });

  it("deletes a project only after explicit confirmation and returns to the overview", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    let deleted = false;
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve(deleted ? [] : [project]);
      if (command === "get_active_project") return Promise.resolve(deleted ? null : project);
      if (command === "delete_project") { deleted = true; return Promise.resolve(undefined); }
      return standard(command);
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Delete project Demo project" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("delete_project", { projectId: project.id }));
    expect(confirm).toHaveBeenCalled();
    expect(await screen.findByText("Create a clear story.")).toBeTruthy();
    expect(await screen.findByText(/and its managed files were deleted/)).toBeTruthy();
    confirm.mockRestore();
  });

  it("opens a video-first editor with the source video, timeline tracks and inspector", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    const video = document.querySelector("video.preview-video") as HTMLVideoElement;
    expect(video.getAttribute("src")).toBe("asset://localhost/" + media.path);
    expect(screen.getByRole("region", { name: "Timeline" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /AI zoom pending 1\.5× at 00:01\.0/ })).toBeTruthy();
    expect(document.querySelectorAll("img.filmstrip-frame")).toHaveLength(2);
    expect(screen.getByText(/No block selected\. Click a block on the timeline/)).toBeTruthy();
    // The step list is a separate panel, not the main workspace.
    expect(screen.queryByRole("textbox", { name: "Step 1 title" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Tutorial steps/ }));
    fireEvent.click(screen.getByRole("button", { name: /Open settings\s*00:00\.0/ }));
    expect(screen.getByRole("textbox", { name: "Step 1 title" })).toBeTruthy();
  });

  it("edits a step in the inspector and saves a new version", async () => {
    const saved: unknown[] = [];
    withTimeline(timeline, (payload) => saved.push(payload));
    render(<App />);
    await openEditor();
    selectBlock("Step 1: Open settings");
    fireEvent.change(screen.getByRole("textbox", { name: "Step title" }), { target: { value: "Open account settings" } });
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export MP4" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toEqual([{
      timeline: { ...timeline, steps: [{ ...timeline.steps[0], title: "Open account settings" }] },
      expectedRevision: 1,
    }]));
    expect(await screen.findByText("All changes saved")).toBeTruthy();
  });

  it("keeps the preview time, timeline selection and keyboard seeking in sync", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    const position = screen.getByLabelText("Playback position");
    expect(position.textContent).toBe("00:00.0 / 00:12.0");
    selectBlock(/AI zoom pending/);
    expect(position.textContent).toBe("00:01.0 / 00:12.0");
    const video = document.querySelector("video.preview-video") as HTMLVideoElement;
    expect(video.currentTime).toBe(1);
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(position.textContent).toBe("00:02.0 / 00:12.0");
    fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
    expect(position.textContent).toBe("00:07.0 / 00:12.0");
    fireEvent.keyDown(window, { key: "End" });
    expect(position.textContent).toBe("00:12.0 / 00:12.0");
    expect(video.currentTime).toBe(12);
    // Typing in a field never triggers editor shortcuts.
    fireEvent.keyDown(window, { key: "Home" });
    selectBlock("Step 1: Open settings");
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Step title" }), { key: "ArrowRight" });
    expect(position.textContent).toBe("00:00.0 / 00:12.0");
  });

  it("clears the selection from the timeline and inspector without deleting blocks", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();

    selectBlock("Step 1: Open settings");
    expect(screen.getByRole("textbox", { name: "Step title" })).toBeTruthy();
    // Creation actions stay available while an existing block is selected.
    expect(screen.getByRole("button", { name: /Add zoom at playhead/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Add caption at playhead/ })).toBeTruthy();

    // The clear-selection control is visible and accessible.
    const clearButtons = screen.getAllByRole("button", { name: "Clear selection" });
    expect(clearButtons.length).toBeGreaterThan(0);
    fireEvent.click(clearButtons[0]);
    expect(screen.queryByRole("textbox", { name: "Step title" })).toBeNull();
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();

    // Escape inside a text field edits text and must not clear the selection.
    selectBlock("Step 1: Open settings");
    const titleField = screen.getByRole("textbox", { name: "Step title" });
    titleField.focus();
    fireEvent.keyDown(titleField, { key: "Escape" });
    expect(screen.getByRole("textbox", { name: "Step title" })).toBeTruthy();

    // Escape clears the selection but never deletes the block.
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("textbox", { name: "Step title" })).toBeNull();
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();

    // Clicking empty timeline space clears the selection and seeks to that point.
    selectBlock("Step 1: Open settings");
    const stepTrack = document.querySelector(".step-track") as HTMLElement;
    fireEvent.pointerDown(stepTrack, { clientX: 200, button: 0 });
    fireEvent.pointerUp(stepTrack, { clientX: 200, button: 0 });
    expect(screen.queryByRole("textbox", { name: "Step title" })).toBeNull();
    expect(screen.getByLabelText("Playback position").textContent).toBe("00:05.0 / 00:12.0");
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();
  });

  it("opens an accessible context menu at the clicked time and inserts there, not at the playhead", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();

    // Move the playhead to 2 s so a playhead-relative insertion would be wrong.
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByLabelText("Playback position").textContent).toBe("00:02.0 / 00:12.0");

    // 40 px of scroll + 80 px of pointer = 3 s at the default 40 px per second.
    const scroller = document.querySelector(".timeline-scroll") as HTMLDivElement;
    Object.defineProperty(scroller, "scrollLeft", { value: 40, writable: true, configurable: true });
    fireEvent.contextMenu(document.querySelector(".caption-track") as HTMLElement, { clientX: 80, clientY: 40, button: 2 });

    const menu = screen.getByRole("menu", { name: "Timeline actions at 00:03.0" });
    expect(menu).toBeTruthy();
    // Markers are not part of the timeline schema, so no fake marker action is offered.
    expect(within(menu).queryByRole("menuitem", { name: /marker/i })).toBeNull();
    expect(document.activeElement).toBe(within(menu).getByRole("menuitem", { name: "Add zoom here" }));

    fireEvent.click(within(menu).getByRole("menuitem", { name: "Add caption here" }));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByLabelText("Playback position").textContent).toBe("00:02.0 / 00:12.0");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.annotations).toEqual([expect.objectContaining({ startMs: 3000, endMs: 6000 })]);
  });

  it("adds a zoom at the clicked context-menu time instead of the playhead", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.contextMenu(document.querySelector(".zoom-track") as HTMLElement, { clientX: 240, clientY: 40, button: 2 });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Add zoom here" }));

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const created = saved[0].timeline.zoomSegments[saved[0].timeline.zoomSegments.length - 1];
    expect(created).toMatchObject({ origin: "manual", approvalStatus: "accepted", startMs: 6000, endMs: 8000 });
  });

  it("preserves block selection on right-click and supports keyboard context-menu actions", async () => {
    const manualZoom = { ...timeline.zoomSegments[0], id: "zoom-m", origin: "manual", approvalStatus: "accepted" as const, evidenceFrameIds: [] };
    withTimeline({ ...timeline, zoomSegments: [manualZoom] });
    render(<App />);
    await openEditor();

    const block = screen.getByRole("button", { name: /^Zoom 1\.5×/ });
    fireEvent.contextMenu(block, { clientX: 60, clientY: 20, button: 2 });
    expect(screen.getByLabelText("Zoom properties")).toBeTruthy();

    const menu = screen.getByRole("menu", { name: /Timeline actions at/ });
    const items = within(menu).getAllByRole("menuitem");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    // Closing the menu does not clear the block selection.
    expect(screen.getByLabelText("Zoom properties")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Zoom 1\.5×/ })).toBeTruthy();

    fireEvent.contextMenu(block, { clientX: 60, clientY: 20, button: 2 });
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Delete selected item" }));
    expect(screen.queryByRole("button", { name: /^Zoom 1\.5×/ })).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("keeps recording actions grouped and exposes long filenames in full on hover", async () => {
    const longName = "enterprise-onboarding-recording-with-a-very-long-descriptive-filename-2026-12-13.mp4";
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "list_recordings") return Promise.resolve([{ ...recording, fileName: longName }]);
      return standard(command);
    });
    render(<App />);

    const name = await screen.findByTitle(longName);
    expect(name.textContent).toBe(longName);
    const row = name.closest(".recording-row");
    expect(row?.querySelector(".recording-actions")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Open editor" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete recording " + longName })).toBeTruthy();
  });

  it("shows a loading state in the recordings card while recordings are read", async () => {
    let resolveRecordings: (value: unknown) => void = () => undefined;
    const pendingRecordings = new Promise((resolve) => { resolveRecordings = resolve; });
    invoke.mockImplementation((command: string) => {
      if (command === "list_projects") return Promise.resolve([project]);
      if (command === "get_active_project") return Promise.resolve(project);
      if (command === "list_recordings") return pendingRecordings;
      return standard(command);
    });
    render(<App />);

    const loadingCard = await screen.findByRole("status");
    expect(loadingCard.textContent).toContain("Loading recordings");
    resolveRecordings([{ ...recording, fileName: "loading-check.mp4" }]);
    expect(await screen.findByTitle("loading-check.mp4")).toBeTruthy();
    expect(screen.queryByText("Loading recordings…")).toBeNull();
  });

  it("moves a zoom by dragging it on the timeline and persists the new timing", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    const manualZoom = { ...timeline.zoomSegments[0], id: "zoom-m", origin: "manual", approvalStatus: "accepted" as const, evidenceFrameIds: [] };
    withTimeline({ ...timeline, zoomSegments: [manualZoom] }, (payload) => saved.push(payload as { timeline: typeof timeline }));
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20, x: 0, y: 0, toJSON: () => ({}) });
    render(<App />);
    await openEditor();
    const block = screen.getByRole("button", { name: /^Zoom 1\.5×/ });
    // Default scale is 40 px per second in jsdom (no layout), so 40 px = 1 s.
    fireEvent.pointerDown(block, { clientX: 50, button: 0 });
    fireEvent.pointerMove(block, { clientX: 90, button: 0 });
    fireEvent.pointerUp(block, { clientX: 90, button: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.zoomSegments[0]).toMatchObject({ startMs: 2000, endMs: 3500 });
    rect.mockRestore();
  });

  it("splits the clip at the playhead, shows the new clip in the inspector and saves both source ranges", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();
    selectBlock(/AI zoom pending/); // seeks the playhead to 00:01.0 (source frame 30)
    fireEvent.click(screen.getByRole("button", { name: /^Split$/ }));
    const inspector = screen.getByLabelText("Video clip properties");
    expect(within(inspector).getByText(/Video clip 2/)).toBeTruthy();
    expect(inspector.textContent).toContain("f30");
    expect(screen.getByLabelText("Playback position").textContent).toBe("00:01.0 / 00:12.0");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.videoTrack).toEqual([
      { kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: 30 },
      { kind: "clip", id: "clip-1-b", sourceInFrame: 30, sourceOutFrame: 360 },
    ]);
    // Splitting does not retime steps, zooms or captions.
    expect(saved[0].timeline.steps).toEqual(timeline.steps);
    expect(saved[0].timeline.zoomSegments).toEqual(timeline.zoomSegments);
  });

  it("undoes and redoes a split from the timeline toolbar", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    selectBlock(/AI zoom pending/);
    fireEvent.click(screen.getByRole("button", { name: /^Split$/ }));
    expect(screen.getByRole("button", { name: /Video clip 2:/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByRole("button", { name: /Video clip 2:/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Video clip 1:/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(screen.getByRole("button", { name: /Video clip 2:/ })).toBeTruthy();
  });

  it("ripple-deletes a clip, closes the gap and drops elements whose footage is gone", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();
    selectBlock(/AI zoom pending/);
    fireEvent.click(screen.getByRole("button", { name: /^Split$/ }));
    const inspector = screen.getByLabelText("Video clip properties");
    fireEvent.click(within(inspector).getByRole("button", { name: "Ripple delete" }));
    expect(screen.getByLabelText("Playback position").textContent).toContain("/ 00:01.0");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.videoTrack).toEqual([{ kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: 30 }]);
    // The step on the surviving first second stays; the zoom lived on removed footage.
    expect(saved[0].timeline.steps.map((step) => step.id)).toEqual(["step-1"]);
    expect(saved[0].timeline.zoomSegments).toEqual([]);
  });

  it("plain delete leaves an explicit gap with the same edited duration", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();
    selectBlock(/AI zoom pending/);
    fireEvent.click(screen.getByRole("button", { name: /^Split$/ }));
    const inspector = screen.getByLabelText("Video clip properties");
    fireEvent.click(within(inspector).getByRole("button", { name: "Delete (leave gap)" }));
    expect(screen.getByLabelText("Playback position").textContent).toBe("00:01.0 / 00:12.0");
    expect(screen.getByRole("button", { name: /Removed footage gap/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.videoTrack).toEqual([
      { kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: 30 },
      { kind: "gap", id: "clip-1-b-gap", durationFrames: 330 },
    ]);
  });

  it("trims a clip start by dragging its edge, snapping to whole frames", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, right: 480, bottom: 20, width: 480, height: 20, x: 0, y: 0, toJSON: () => ({}) });
    render(<App />);
    await openEditor();
    const block = screen.getByRole("button", { name: /Video clip 1:/ });
    // 40 px at the default 40 px/s is one second = 30 frames at 30 fps.
    fireEvent.pointerDown(block, { clientX: 2, button: 0 });
    fireEvent.pointerMove(block, { clientX: 42, button: 0 });
    fireEvent.pointerUp(block, { clientX: 42, button: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.videoTrack).toEqual([{ kind: "clip", id: "clip-1", sourceInFrame: 30, sourceOutFrame: 360 }]);
    rect.mockRestore();
  });

  it("applies an AI zoom suggestion, moves its focus in the preview and adds a caption at the playhead", async () => {
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline(timeline, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();
    selectBlock(/AI zoom pending/);
    fireEvent.click(screen.getByRole("button", { name: "Apply zoom" }));
    const focusX = screen.getByRole("spinbutton", { name: "Focus X" });
    fireEvent.change(focusX, { target: { value: "60" } });
    fireEvent.blur(focusX);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /Add caption at playhead/ }));
    fireEvent.change(screen.getByLabelText("Caption text"), { target: { value: "اضغط على الإعدادات" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const document = saved[0].timeline;
    expect(document.schemaVersion).toBe(3);
    expect(document.frameRateNum).toBe(30);
    expect(document.videoTrack).toEqual([{ kind: "clip", id: "clip-1", sourceInFrame: 0, sourceOutFrame: 360 }]);
    expect(document.zoomSegments[0]).toMatchObject({ approvalStatus: "accepted", transitionDurationMs: 250, x: 0.4, width: 0.4 });
    expect(document.annotations).toEqual([expect.objectContaining({
      text: "اضغط على الإعدادات", language: "mixed", direction: "auto", origin: "manual", startMs: 1000, endMs: 4000,
    })]);
  });



  it("switches between persistent light and dark themes", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Switch to light theme" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
    expect(screen.getByRole("button", { name: "Switch to dark theme" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("dark"));
  });

  it("applies shared caption size and colors to every caption while keeping per-caption controls", async () => {
    const firstCaption = {
      id: "caption-ar", text: "افتح الإعدادات", language: "ar" as const,
      startMs: 0, endMs: 1000, x: 0.5, y: 0.92, maxWidth: 0.84,
      fontSize: 44, foreground: "#FFFFFF", background: "#000000B3",
      alignment: "center" as const, direction: "rtl" as const, origin: "ai" as const,
    };
    const secondCaption = {
      ...firstCaption, id: "caption-en", text: "Open settings", language: "en" as const,
      startMs: 1000, endMs: 2000, direction: "ltr" as const,
    };
    const saved: Array<{ timeline: typeof timeline }> = [];
    withTimeline({ ...timeline, annotations: [firstCaption, secondCaption] }, (payload) => saved.push(payload as { timeline: typeof timeline }));
    render(<App />);
    await openEditor();
    selectBlock("Caption: افتح الإعدادات");
    expect(screen.getByLabelText("Caption text color")).toBeTruthy();
    expect(screen.getByLabelText("Caption background color")).toBeTruthy();
    // The caption is visible in the preview at the playhead.
    expect(document.querySelector(".preview-caption")?.textContent).toBe("افتح الإعدادات");

    const size = screen.getByLabelText("All captions size");
    fireEvent.change(size, { target: { value: "52" } });
    fireEvent.blur(size);
    fireEvent.change(screen.getByLabelText("All captions text color"), { target: { value: "#aabbcc" } });
    fireEvent.change(screen.getByLabelText("All captions background color"), { target: { value: "#123456" } });
    fireEvent.change(screen.getByLabelText("All captions background opacity"), { target: { value: "55" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply to all captions" }));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].timeline.annotations).toEqual([
      expect.objectContaining({ id: "caption-ar", fontSize: 52, foreground: "#aabbcc", background: "#1234568C", direction: "rtl" }),
      expect.objectContaining({ id: "caption-en", fontSize: 52, foreground: "#aabbcc", background: "#1234568C", direction: "ltr" }),
    ]);
  });

  it("exports only the saved timeline revision and shows a persistent verified completion panel exactly once", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_render", {
      recordingId: timeline.recordingId,
      expectedRevision: timeline.revision,
    }));
    // Exactly one success heading, with filename, duration, resolution and size.
    expect(await screen.findAllByText("Export completed successfully")).toHaveLength(1);
    expect(screen.getByText("Screenstory-tutorial-r1730000000000-123.mp4")).toBeTruthy();
    expect(screen.getByText(/tutorial\.mp4/)).toBeTruthy();
    expect(screen.getByText(/00:12\.0 · 1920 × 1080 · 2\.0 MB/)).toBeTruthy();
    // The editor and timeline stay put behind the completion panel.
    expect(screen.getByRole("region", { name: "Video preview" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();
    // Watch uses the in-app player over the Tauri asset protocol for the real path.
    fireEvent.click(screen.getByRole("button", { name: "Watch video" }));
    expect(screen.getByRole("dialog", { name: "Exported video" }).querySelector("video")?.getAttribute("src")).toMatch(/tutorial\.mp4$/);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    // Open folder goes through the Rust command keyed by run id, never a raw path.
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("open_export_folder", { runId: "r1730000000000-123" }));
    // Dismissing hides the fresh panel but keeps the compact last-export strip.
    fireEvent.click(screen.getByRole("button", { name: "Dismiss export completion" }));
    await waitFor(() => expect(screen.queryByText("Export completed successfully")).toBeNull());
    expect(screen.getByText(/Last export ready/)).toBeTruthy();
    expect(screen.getByRole("region", { name: "Video preview" })).toBeTruthy();
  });

  it("export again from the completion panel starts a new run without losing the timeline", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    expect(await screen.findByText("Export completed successfully")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Export again" }));
    await waitFor(() => {
      const starts = invoke.mock.calls.filter(([command]: unknown[]) => command === "start_render");
      expect(starts).toHaveLength(2);
    });
    expect(await screen.findAllByText("Export completed successfully")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Step 1: Open settings" })).toBeTruthy();
  });

  it("shows preparing and validating phases instead of a generic exporting label", async () => {
    withTimelineRender(timeline, { ...completedRender, status: "validating", progress: 92, outputPath: null });
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    expect(await screen.findByText("Validating export…")).toBeTruthy();
    expect(screen.queryByText("Export completed successfully")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel export" })).toBeTruthy();
  });

  it("does not claim success when the export fails validation", async () => {
    withTimelineRender(timeline, {
      ...completedRender, status: "failed", progress: 0, outputPath: null, errorCode: "EXPORT_OUTPUT_INVALID",
    });
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    expect(await screen.findByText(/Export failed \(EXPORT_OUTPUT_INVALID\)/)).toBeTruthy();
    expect(screen.getByText(/previous successful export was not deleted/)).toBeTruthy();
    expect(screen.queryByText("Export completed successfully")).toBeNull();
    expect(screen.getByRole("region", { name: "Video preview" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export again" })).toBeTruthy();
  });

  it("reports the actual problem when the exported file is missing", async () => {
    withTimelineRender(timeline, {
      ...completedRender, status: "missing", progress: 100, outputPath: null, errorCode: "EXPORT_OUTPUT_MISSING",
    });
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    expect(await screen.findByText(/no longer on disk \(EXPORT_OUTPUT_MISSING\)/)).toBeTruthy();
    expect(screen.queryByText("Export completed successfully")).toBeNull();
    expect(screen.queryByRole("button", { name: "Watch video" })).toBeNull();
  });

  it("shows completion when polling observes the transition to completed", async () => {
    let calls = 0;
    withTimelineRender(timeline, () => {
      calls += 1;
      return calls < 2
        ? { ...completedRender, status: "rendering", progress: 42, outputPath: null }
        : completedRender;
    });
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    expect(await screen.findByText("Exporting… 42%")).toBeTruthy();
    expect(await screen.findAllByText("Export completed successfully", {}, { timeout: 4000 })).toHaveLength(1);
  });

  it("shows the latest history export as a compact strip, without a fresh success panel", async () => {
    withTimelineRender(timeline, completedRender, [completedRender]);
    render(<App />);
    await openEditor();
    expect(await screen.findByText(/Last export ready/)).toBeTruthy();
    expect(screen.queryByText("Export completed successfully")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open folder" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("open_export_folder", { runId: "r1730000000000-123" }));
    fireEvent.click(screen.getByRole("button", { name: "Watch video" }));
    expect(screen.getByRole("dialog", { name: "Exported video" }).querySelector("video")?.getAttribute("src")).toMatch(/tutorial\.mp4$/);
  });

  it("asks before leaving the editor with unsaved changes", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    selectBlock("Step 1: Open settings");
    fireEvent.change(screen.getByRole("textbox", { name: "Step title" }), { target: { value: "Changed" } });
    fireEvent.click(screen.getByRole("button", { name: "Back to project" }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Video preview" })).toBeTruthy();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Back to project" }));
    expect(await screen.findByText("Your videos")).toBeTruthy();
    confirm.mockRestore();
  });

  it("shows which build is running", async () => {
    invoke.mockImplementation((command: string) => command === "get_app_info"
      ? Promise.resolve({ ...appInfo, commit: "9559a14-dirty", branch: "feat/x", buildProfile: "development", executable: "/repo/target/debug/screenstory" })
      : standard(command));
    render(<App />);
    const build = await screen.findByLabelText("Build");
    expect(build.textContent).toBe("v0.2.0 · 9559a14-dirty · development build");
    expect(build.getAttribute("title")).toMatch(/Running from \/repo\/target\/debug\/screenstory/);
  });

  it("surfaces a native startup/storage error without crashing", async () => {
    invoke.mockImplementation((command: string) => command === "get_app_info"
      ? Promise.resolve(appInfo)
      : command === "list_projects"
        ? Promise.reject(new Error("storage unavailable"))
        : standard(command));
    render(<App />);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
