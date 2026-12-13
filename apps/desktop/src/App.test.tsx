import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  schemaVersion: 2, timelineId: "t12345-77", recordingId: "recording-1",
  sourceFileName: "recording-1.mp4", sourceDurationMs: 12000, sourceAnalysisRunId: "a12345-77",
  revision: 1, createdAtMs: 100, updatedAtMs: 100, status: "draft", language: "en",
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
    });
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
    expect(screen.getByText(/Select a block on the timeline/)).toBeTruthy();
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
    expect(document.schemaVersion).toBe(2);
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

  it("exports only the saved timeline revision and shows the verified MP4 result", async () => {
    withTimeline(timeline);
    render(<App />);
    await openEditor();
    fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("start_render", {
      recordingId: timeline.recordingId,
      expectedRevision: timeline.revision,
    }));
    expect(await screen.findByText(/Export ready · 2\.0 MB · 1 zooms · 1 captions · with audio/)).toBeTruthy();
    expect(screen.getByText(/tutorial\.mp4/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Watch export" }));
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
