import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open as openDirectoryDialog } from "@tauri-apps/plugin-dialog";
import EditorWorkspace from "./editor/EditorWorkspace";
import { TERMINAL_RENDER_STATES, friendlyError } from "./types";
import type { AppInfo, Project, Recording, RenderStatus, StorageLocation, TimelineDocument } from "./types";

type Dependency = { id: string; feature: string; status: "available" | "missing" | "unsupported" | "error"; version: string | null; impact: string; packages?: string[]; canInstall: boolean; remediation: string | null };
type DependencyInstallEvent = { dependencyId: string; stream: string; line: string };
type DependencyReport = { dependencies: Dependency[] };
type CaptureSource = {
  id: string; name: string; sourceType: "display" | "window"; backend: string;
  width: number; height: number; isAvailable: boolean; isMinimized: boolean; appHint: string | null;
};
type CaptureStatus = { isRecording: boolean; fileName: string | null; startedAtMs: number | null; warning?: string | null };
type RenderStarted = { runId: string; timelineId: string; timelineRevision: number; outputFileName: string };
type GeminiModelSettings = { primaryModel: string; fallbackModel: string | null; automaticFallback: boolean };
type AnalysisStarted = {
  runId: string; recordingId: string; fileName: string; model: string;
  primaryModel: string; fallbackModel: string | null; automaticFallback: boolean;
};
type AnalysisStatus = {
  runId: string; recordingId: string; sourceFileName: string; status: string;
  completedFrames: number; totalFrames: number; totalBytes: number;
  durationSeconds: number | null; provider: string; model: string;
  primaryModel: string; fallbackModel: string | null; automaticFallback: boolean;
  errorCode: string | null; workflowDescription: string; language: string;
};
type AnalysisDraft = {
  schemaVersion: number; summary: string; status: string; language: string; warnings: string[];
  steps: { id: string; title: string; description: string; startMs: number; endMs: number; confidence: number; evidenceKind: string; evidenceFrameIds: string[] }[];
  zoomSuggestions: { id: string; startMs: number; endMs: number; x: number; y: number; width: number; height: number; targetScale: number; rationale: string; evidenceFrameIds: string[] }[];
};
type ThemeMode = "dark" | "light";

function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours, minutes, remainder].map((part) => String(part).padStart(2, "0")).join(":");
}
function formatDate(value: string): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "Recently";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(numeric));
}
export default function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [dependencies, setDependencies] = useState<DependencyReport | null>(null);
  const [installingDependency, setInstallingDependency] = useState<string | null>(null);
  const [dependencyInstallOutput, setDependencyInstallOutput] = useState<string[]>([]);
  const [capture, setCapture] = useState<CaptureStatus>({ isRecording: false, fileName: null, startedAtMs: null });
  const [captureSources, setCaptureSources] = useState<CaptureSource[]>([]);
  const [selectedCaptureSourceId, setSelectedCaptureSourceId] = useState("");
  const [clock, setClock] = useState(Date.now());
  const [projectName, setProjectName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showStorageSettings, setShowStorageSettings] = useState(false);
  const [storageLocation, setStorageLocation] = useState<StorageLocation | null>(null);
  const [storageBusy, setStorageBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [geminiKeyConfigured, setGeminiKeyConfigured] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [geminiModelSettings, setGeminiModelSettings] = useState<GeminiModelSettings>({
    primaryModel: "gemini-3.6-flash",
    fallbackModel: "gemini-3.5-flash-lite",
    automaticFallback: true,
  });
  const [geminiSettingsBusy, setGeminiSettingsBusy] = useState(false);
  const [workflowDescription, setWorkflowDescription] = useState("");
  const [analysisLanguage, setAnalysisLanguage] = useState<"auto" | "en" | "ar">("auto");
  const [activeAnalysis, setActiveAnalysis] = useState<AnalysisStatus | null>(null);
  const [analysisDraft, setAnalysisDraft] = useState<AnalysisDraft | null>(null);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [credentialStoreAvailable, setCredentialStoreAvailable] = useState(true);
  const [timeline, setTimeline] = useState<TimelineDocument | null>(null);
  const [timelineBusy, setTimelineBusy] = useState(false);
  const [savedTimelineSignature, setSavedTimelineSignature] = useState<string | null>(null);
  const [renderStatus, setRenderStatus] = useState<RenderStatus | null>(null);
  const [renderBusy, setRenderBusy] = useState(false);
  // The export that completed during this session and has not been dismissed.
  // Only runs started here can set it, so reopening the editor on an old export
  // shows the compact history strip instead of a fresh success panel.
  const [exportCompletion, setExportCompletion] = useState<RenderStatus | null>(null);
  const startedRenderRunId = useRef<string | null>(null);
  const completionNotifiedForRun = useRef<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem("screenstory-theme");
    return saved === "light" ? "light" : "dark";
  });

  const ffmpeg = dependencies?.dependencies.find((item) => item.id === "ffmpeg");

  const selectedCaptureSource = captureSources.find((source) => source.id === selectedCaptureSourceId);
  const availableCaptureSources = captureSources.filter((source) => source.isAvailable);
  const elapsedSeconds = useMemo(() => capture.startedAtMs === null ? 0 : Math.floor((clock - capture.startedAtMs) / 1000), [capture.startedAtMs, clock]);
  const timelineDirty = !!timeline && savedTimelineSignature !== JSON.stringify(timeline);
  const renderInProgress = !!renderStatus && !TERMINAL_RENDER_STATES.includes(renderStatus.status);

  async function installDependency(dependency: Dependency): Promise<boolean> {
    if (!dependency.canInstall || installingDependency) return false;
    const packages = dependency.packages ?? [];
    if (packages.length === 0) {
      setError("Screenstory could not determine a safe package list for this dependency.");
      return false;
    }
    const approved = window.confirm(
      "Screenstory needs " + dependency.feature + ".\n\nPackages to install: " + packages.join(", ") +
      "\n\nPurpose: " + dependency.impact +
      "\n\nAPT will download and install these packages. No third-party repositories or signing keys will be added. Your system will request administrator approval."
    );
    if (!approved) return false;

    setInstallingDependency(dependency.id);
    setDependencyInstallOutput([]);
    setError(null);
    setNotice("Installing " + dependency.feature + ". Approve the system authentication prompt…");
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listen<DependencyInstallEvent>("dependency-install-output", (event) => {
        if (event.payload.dependencyId !== dependency.id) return;
        setDependencyInstallOutput((current) => [...current.slice(-14), event.payload.line]);
      });
      const report = await invoke<DependencyReport>("install_dependency", { dependencyId: dependency.id });
      setDependencies(report);
      const installed = report.dependencies.find((item) => item.id === dependency.id);
      if (installed?.status === "available") {
        setNotice(dependency.feature + " is installed and verified. Screenstory can now use this feature.");
        return true;
      }
      setNotice(null);
      setError("The package manager finished, but Screenstory could not verify " + dependency.feature + ". Recheck the system packages.");
      return false;
    } catch (reason) {
      setNotice(null);
      setError(friendlyError(reason));
      const refreshed = await invoke<DependencyReport>("check_dependencies").catch(() => null);
      if (refreshed) setDependencies(refreshed);
      return false;
    } finally {
      unlisten?.();
      setInstallingDependency(null);
    }
  }

  async function ensureRuntimeDependency(dependencyId: string): Promise<boolean> {
    const report = await invoke<DependencyReport>("check_dependencies").catch((reason) => {
      setError(friendlyError(reason));
      return null;
    });
    if (report) setDependencies(report);
    const dependency = report?.dependencies.find((item) => item.id === dependencyId);
    if (!dependency) {
      setError("Screenstory could not verify a required runtime component. Recheck system dependencies and try again.");
      return false;
    }
    if (dependency.status === "available") return true;
    if (dependency.status === "missing" && dependency.canInstall) {
      return installDependency(dependency);
    }
    setError(dependency.remediation ?? dependency.impact);
    return false;
  }

  async function refreshProjects() {
    const [allProjects, current] = await Promise.all([
      invoke<Project[]>("list_projects"),
      invoke<Project | null>("get_active_project"),
    ]);
    setProjects(allProjects);
    setActiveProject(current);
    setRecordings(current ? await invoke<Recording[]>("list_recordings") : []);
    if (current) {
      const modelSettings = await invoke<GeminiModelSettings>("get_gemini_model_settings");
      setGeminiModelSettings(modelSettings);
    } else {
      setGeminiModelSettings({
        primaryModel: "gemini-3.6-flash",
        fallbackModel: "gemini-3.5-flash-lite",
        automaticFallback: true,
      });
    }
  }
  async function refreshCaptureSources() {
    const sources = await invoke<CaptureSource[]>("list_capture_sources");
    setCaptureSources(sources);
    setSelectedCaptureSourceId((previous) => (
      sources.some((source) => source.id === previous && source.isAvailable)
        ? previous
        : (sources.find((source) => source.isAvailable)?.id ?? "")
    ));
    return sources;
  }
  async function bootstrap() {
    setLoading(true);
    setError(null);
    try {
      const [info, report, currentCapture, sources] = await Promise.all([
        invoke<AppInfo>("get_app_info"),
        invoke<DependencyReport>("check_dependencies"),
        invoke<CaptureStatus>("get_recording_status"),
        invoke<CaptureSource[]>("list_capture_sources").catch(() => []),
      ]);
      setAppInfo(info);
      setDependencies(report);
      setCapture(currentCapture);
      setCaptureSources(sources);
      setSelectedCaptureSourceId(sources.find((source) => source.isAvailable)?.id ?? "");
      const keyStatus = await invoke<{ configured: boolean }>("get_gemini_key_status").catch(() => {
        setCredentialStoreAvailable(false);
        return { configured: false };
      });
      setGeminiKeyConfigured(keyStatus.configured);
      await refreshProjects();
    } catch (reason) {
      setError(friendlyError(reason));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void bootstrap(); }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    document.documentElement.style.colorScheme = themeMode;
    window.localStorage.setItem("screenstory-theme", themeMode);
  }, [themeMode]);
  useEffect(() => {
    if (!activeAnalysis?.runId || ["awaiting_cloud_consent", "completed", "failed", "cancelled"].includes(activeAnalysis.status)) return;
    const runId = activeAnalysis.runId;
    const timer = window.setInterval(() => {
      void invoke<AnalysisStatus>("get_analysis_status", { runId })
        .then((next) => setActiveAnalysis(next))
        .catch((reason) => setError(friendlyError(reason)));
    }, 900);
    return () => window.clearInterval(timer);
  }, [activeAnalysis?.runId, activeAnalysis?.status]);

  useEffect(() => {
    if (!activeAnalysis || activeAnalysis.status !== "completed" || analysisDraft) return;
    void invoke<AnalysisDraft>("get_analysis_draft", { runId: activeAnalysis.runId })
      .then(setAnalysisDraft)
      .catch((reason) => setError(friendlyError(reason)));
  }, [activeAnalysis?.runId, activeAnalysis?.status, analysisDraft]);

  // Record a polled/initial render status. A completion panel is raised exactly
  // once per started run, and only for a backend-verified "completed" status
  // that carries an output path (Rust converts missing files to "missing").
  function observeRenderStatus(next: RenderStatus) {
    setRenderStatus(next);
    if (next.status === "completed" && next.outputPath
      && next.runId === startedRenderRunId.current
      && completionNotifiedForRun.current !== next.runId) {
      completionNotifiedForRun.current = next.runId;
      setExportCompletion(next);
    }
  }

  useEffect(() => {
    if (!renderStatus?.runId || ["completed", "failed", "cancelled", "interrupted", "missing"].includes(renderStatus.status)) return;
    const runId = renderStatus.runId;
    const timer = window.setInterval(() => {
      void invoke<RenderStatus>("get_render_status", { runId })
        .then(observeRenderStatus)
        .catch((reason) => setError(friendlyError(reason)));
    }, 700);
    return () => window.clearInterval(timer);
  }, [renderStatus?.runId, renderStatus?.status]);

  useEffect(() => {
    if (!capture.isRecording) return;
    const timer = window.setInterval(() => setClock(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [capture.isRecording]);

  useEffect(() => {
    if (!capture.isRecording) return;
    const timer = window.setInterval(() => {
      void invoke<CaptureStatus>("get_recording_status")
        .then((next) => {
          setCapture(next);
          if (next.warning) {
            setNotice(next.warning);
            void refreshProjects().catch((reason) => setError(friendlyError(reason)));
            void refreshCaptureSources().catch(() => undefined);
          }
        })
        .catch((reason) => setError(friendlyError(reason)));
    }, 1200);
    return () => window.clearInterval(timer);
  }, [capture.isRecording]);

  async function openStorageSettings() {
    setError(null);
    setStorageBusy(true);
    try {
      const current = await invoke<StorageLocation>("get_storage_location");
      setStorageLocation(current);
      setShowStorageSettings(true);
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setStorageBusy(false); }
  }
  async function chooseStorageLocation() {
    setError(null);
    try {
      const selected = await openDirectoryDialog({
        directory: true,
        multiple: false,
        title: "Choose where new Screenstory projects are stored",
      });
      if (typeof selected !== "string") return;
      setStorageBusy(true);
      const saved = await invoke<StorageLocation>("set_storage_location", { path: selected });
      setStorageLocation(saved);
      setNotice("New projects will be saved in " + saved.path + ". Your existing projects stay where they are.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setStorageBusy(false); }
  }

  async function createProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(null);
    try {
      const created = await invoke<Project>("create_project", { name: projectName });
      setActiveProject(created); setProjectName(""); setShowCreate(false);
      setNotice("Project “" + created.name + "” is ready.");
      await refreshProjects();
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  async function openProject(project: Project) {
    setBusy(true); setError(null);
    try {
      const opened = await invoke<Project>("open_project", { projectId: project.id });
      setActiveProject(opened); setActiveAnalysis(null); setAnalysisDraft(null); setTimeline(null); setSavedTimelineSignature(null); setRenderStatus(null); setExportCompletion(null); setNotice("Opened “" + opened.name + "”.");
      await refreshProjects();
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  async function forgetProject(project: Project) {
    const approved = window.confirm(
      "Remove “" + project.name + "” from the project list?\n\nIts folder (" + (project.location ?? "unknown location") + ") is not available right now. No files are deleted. If the folder becomes available again in a known location, the project reappears."
    );
    if (!approved) return;
    setBusy(true); setError(null);
    try {
      await invoke("forget_project", { projectId: project.id });
      await refreshProjects();
      setNotice("“" + project.name + "” was removed from the list. No files were deleted.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  function closeEditor() {
    setTimeline(null);
    setSavedTimelineSignature(null);
    setNotice(null);
    void refreshProjects().catch((reason) => setError(friendlyError(reason)));
  }
  async function deleteProject(project: Project) {
    const approved = window.confirm(
      "Permanently delete project “" + project.name + "”? This removes its recordings, sampled frames, analyses, timelines, and exported videos. This cannot be undone."
    );
    if (!approved) return;
    setBusy(true); setError(null);
    try {
      await invoke("delete_project", { projectId: project.id });
      if (activeProject?.id === project.id) {
        setActiveProject(null);
        setRecordings([]);
        setActiveAnalysis(null);
        setAnalysisDraft(null);
        setTimeline(null);
        setSavedTimelineSignature(null);
        setRenderStatus(null); setExportCompletion(null);
      }
      await refreshProjects();
      setNotice("Project “" + project.name + "” and its managed files were deleted.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  async function deleteRecording(recording: Recording) {
    const approved = window.confirm(
      "Permanently delete “" + recording.fileName + "”? This removes the original video, its AI analysis, editable timeline, and generated exports. This cannot be undone."
    );
    if (!approved) return;
    setBusy(true); setError(null);
    try {
      await invoke("delete_recording", { recordingId: recording.id });
      if (activeAnalysis?.recordingId === recording.id) {
        setActiveAnalysis(null);
        setAnalysisDraft(null);
      }
      if (timeline?.recordingId === recording.id) {
        setTimeline(null);
        setSavedTimelineSignature(null);
      }
      if (renderStatus?.recordingId === recording.id) { setRenderStatus(null); setExportCompletion(null); }
      await refreshProjects();
      setNotice("Recording “" + recording.fileName + "” and its managed data were deleted.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setBusy(false); }
  }
  async function saveGeminiModelSettings(primaryModel: string, automaticFallback: boolean) {
    setGeminiSettingsBusy(true);
    setError(null);
    try {
      const saved = await invoke<GeminiModelSettings>("save_gemini_model_settings", { primaryModel, automaticFallback });
      setGeminiModelSettings(saved);
      setNotice("Gemini model settings saved for this project.");
    } catch (reason) {
      setError(friendlyError(reason));
      const persisted = await invoke<GeminiModelSettings>("get_gemini_model_settings").catch(() => null);
      if (persisted) setGeminiModelSettings(persisted);
    } finally {
      setGeminiSettingsBusy(false);
    }
  }

  async function saveGeminiKey() {
    setAnalysisBusy(true); setError(null);
    try {
      const status = await invoke<{ configured: boolean }>("save_gemini_api_key", { apiKey: geminiKeyInput });
      setGeminiKeyConfigured(status.configured);
      setGeminiKeyInput("");
      setCredentialStoreAvailable(true);
      setNotice("Gemini API key saved in your desktop credential store.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setAnalysisBusy(false); }
  }
  async function deleteGeminiKey() {
    setAnalysisBusy(true); setError(null);
    try {
      await invoke("delete_gemini_api_key");
      setGeminiKeyConfigured(false);
      setNotice("Gemini API key removed from your desktop credential store.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setAnalysisBusy(false); }
  }
  async function startAnalysis(recording: Recording) {
    setAnalysisBusy(true); setError(null); setNotice(null); setAnalysisDraft(null);
    try {
      if (!await ensureRuntimeDependency("ffmpeg")) return;
      const started = await invoke<AnalysisStarted>("start_analysis", {
        recordingId: recording.id,
        workflowDescription,
        language: analysisLanguage,
      });
      setActiveAnalysis({
        runId: started.runId, recordingId: started.recordingId, sourceFileName: started.fileName,
        status: "extracting_frames", completedFrames: 0, totalFrames: 0, totalBytes: 0,
        durationSeconds: null, provider: "gemini", model: started.model,
        primaryModel: started.primaryModel, fallbackModel: started.fallbackModel,
        automaticFallback: started.automaticFallback,
        errorCode: null, workflowDescription, language: analysisLanguage,
      });
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setAnalysisBusy(false); }
  }
  async function sendAnalysisToGemini() {
    if (!activeAnalysis || activeAnalysis.status !== "awaiting_cloud_consent") return;
    const megabytes = (activeAnalysis.totalBytes / (1024 * 1024)).toFixed(2);
    const approved = window.confirm(
      "Send " + activeAnalysis.completedFrames + " sampled JPEG frames (" + megabytes + " MiB) and the optional workflow description to Google Gemini?\n\nPrimary model: " + activeAnalysis.primaryModel +
      (activeAnalysis.primaryModel === "gemini-3.1-pro-preview"
        ? "\nBilling notice: Gemini 3.1 Pro Preview requires a paid Gemini API tier; it is not available on the Free tier."
        : "") +
      (activeAnalysis.automaticFallback && activeAnalysis.fallbackModel
        ? "\nAutomatic server-error fallback: " + activeAnalysis.fallbackModel
        : "\nAutomatic model fallback: disabled") +
      "\n\nIf the primary model remains unavailable after retries, the same approved sampled frames may also be sent to the fallback model. The original MP4 will NOT be uploaded. Sampled frames may contain private information; automatic redaction is not guaranteed. Continue only if you approve this transfer to Google Gemini."
    );
    if (!approved) return;
    setAnalysisBusy(true); setError(null);
    try {
      await invoke("send_analysis_to_gemini", { runId: activeAnalysis.runId });
      setActiveAnalysis({ ...activeAnalysis, status: "sending_to_provider" });
      setNotice("Sampled frames sent to Gemini. Preparing your tutorial draft…");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setAnalysisBusy(false); }
  }
  async function cancelAnalysis() {
    if (!activeAnalysis) return;
    try {
      await invoke("cancel_analysis", { runId: activeAnalysis.runId });
      const next = await invoke<AnalysisStatus>("get_analysis_status", { runId: activeAnalysis.runId });
      setActiveAnalysis(next);
      setNotice("Analysis cancelled. The original recording was not changed.");
    } catch (reason) { setError(friendlyError(reason)); }
  }

  async function createEditableTimeline() {
    if (!activeAnalysis || activeAnalysis.status !== "completed") return;
    setTimelineBusy(true); setError(null);
    try {
      const created = await invoke<TimelineDocument>("create_timeline_from_draft", { runId: activeAnalysis.runId });
      setTimeline(created);
      setSavedTimelineSignature(JSON.stringify(created));
      setRecordings((current) => current.map((recording) => recording.id === created.recordingId ? { ...recording, hasTimeline: true } : recording));
      setRenderStatus(null); setExportCompletion(null);
      setNotice(null);
    } catch (reason) {
      const existing = recordings.find((recording) => recording.id === activeAnalysis.recordingId);
      if (reason && typeof reason === "object" && "code" in reason && reason.code === "TIMELINE_ALREADY_EXISTS" && existing) {
        setTimelineBusy(false);
        await openTimeline({ ...existing, hasTimeline: true });
        setNotice("This recording was already being edited, so your existing edits were kept. The new AI results were not applied.");
        return;
      }
      setError(friendlyError(reason));
    }
    finally { setTimelineBusy(false); }
  }
  async function openTimeline(recording: Recording) {
    if (!recording.hasTimeline) {
      setNotice("Analyze this recording with AI first. Screenstory then opens it in the editor.");
      return;
    }
    setTimelineBusy(true); setError(null); setNotice(null);
    try {
      const opened = await invoke<TimelineDocument | null>("get_timeline_for_recording", { recordingId: recording.id });
      if (!opened) {
        setRecordings((current) => current.map((item) => item.id === recording.id ? { ...item, hasTimeline: false } : item));
        setTimeline(null);
        setSavedTimelineSignature(null);
        setRenderStatus(null); setExportCompletion(null);
        setNotice("The timeline index does not contain a saved timeline for this recording. Re-run analysis and create a new editable timeline.");
      } else {
        setTimeline(opened);
        setSavedTimelineSignature(JSON.stringify(opened));
        const history = await invoke<RenderStatus[]>("list_render_history", { recordingId: opened.recordingId }).catch(() => []);
        setRenderStatus(history[0] ?? null);
        setNotice(null);
      }
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setTimelineBusy(false); }
  }
  async function saveTimeline() {
    if (!timeline) return;
    setTimelineBusy(true); setError(null);
    try {
      const saved = await invoke<TimelineDocument>("save_timeline", { timeline, expectedRevision: timeline.revision });
      setTimeline(saved);
      setSavedTimelineSignature(JSON.stringify(saved));
      setNotice("Saved. Earlier versions are kept in the project folder.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setTimelineBusy(false); }
  }
  async function reloadTimeline() {
    if (!timeline) return;
    setTimelineBusy(true); setError(null);
    try {
      const latest = await invoke<TimelineDocument | null>("get_timeline_for_recording", { recordingId: timeline.recordingId });
      if (latest) { setTimeline(latest); setSavedTimelineSignature(JSON.stringify(latest)); setNotice("Unsaved changes were discarded."); }
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setTimelineBusy(false); }
  }

  async function startExport() {
    if (!timeline) return;
    if (timelineDirty) {
      setError("Save your changes before exporting.");
      return;
    }
    setRenderBusy(true); setError(null); setNotice(null); setExportCompletion(null);
    try {
      if (!await ensureRuntimeDependency("ffmpeg-export")) return;
      const activeZooms = timeline.zoomSegments.some((zoom) =>
        (zoom.origin === "manual" && zoom.approvalStatus !== "rejected")
        || (zoom.origin === "ai" && zoom.approvalStatus === "accepted")
      );
      if (activeZooms && !await ensureRuntimeDependency("zoom-effects")) return;
      if (timeline.annotations.length > 0) {
        if (!await ensureRuntimeDependency("caption-rendering")) return;
        if (!await ensureRuntimeDependency("caption-fonts")) return;
        const includesArabic = timeline.annotations.some((annotation) =>
          annotation.language !== "en" || /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(annotation.text)
        );
        if (includesArabic && !await ensureRuntimeDependency("arabic-shaping")) return;
      }
      const started = await invoke<RenderStarted>("start_render", {
        recordingId: timeline.recordingId,
        expectedRevision: timeline.revision,
      });
      startedRenderRunId.current = started.runId;
      completionNotifiedForRun.current = null;
      const initial = await invoke<RenderStatus>("get_render_status", { runId: started.runId });
      observeRenderStatus(initial);
      setNotice(null);
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setRenderBusy(false); }
  }
  async function cancelExport() {
    if (!renderStatus || ["completed", "failed", "cancelled", "interrupted", "missing"].includes(renderStatus.status)) return;
    setRenderBusy(true);
    try {
      await invoke("cancel_render", { runId: renderStatus.runId });
      const next = await invoke<RenderStatus>("get_render_status", { runId: renderStatus.runId });
      observeRenderStatus(next);
      setNotice("Export cancellation requested. The source recording and saved timeline remain unchanged.");
    } catch (reason) { setError(friendlyError(reason)); }
    finally { setRenderBusy(false); }
  }
  async function openExportFolder(runId: string) {
    try {
      await invoke("open_export_folder", { runId });
    } catch (reason) { setError(friendlyError(reason)); }
  }

  async function startRecording() {
    setBusy(true); setError(null); setNotice(null);
    try {
      if (!selectedCaptureSourceId || !selectedCaptureSource?.isAvailable) {
        throw new Error("Choose an available desktop or window source before starting a recording.");
      }
      if (!await ensureRuntimeDependency("ffmpeg")) return;
      const started = await invoke<{ fileName: string; startedAtMs: number }>("start_recording", {
        captureSourceId: selectedCaptureSourceId,
      });
      setCapture({ isRecording: true, fileName: started.fileName, startedAtMs: started.startedAtMs });
      setClock(Date.now());
    } catch (reason) {
      setError(friendlyError(reason));
      const report = await invoke<DependencyReport>("check_dependencies").catch(() => null);
      if (report) setDependencies(report);
    } finally { setBusy(false); }
  }
  async function stopRecording() {
    setBusy(true); setError(null);
    try {
      const saved = await invoke<Recording>("stop_recording");
      setCapture({ isRecording: false, fileName: null, startedAtMs: null });
      setNotice("Saved " + saved.fileName + " · " + formatDuration(saved.durationSeconds) + " · " + (saved.captureSourceName ?? "capture source"));
      await refreshProjects();
    } catch (reason) {
      setError(friendlyError(reason));
      const status = await invoke<CaptureStatus>("get_recording_status").catch(() => null);
      if (status) setCapture(status);
    } finally { setBusy(false); }
  }

  const buildLabel = appInfo
    ? "v" + appInfo.version + (appInfo.commit ? " · " + appInfo.commit : "") + (appInfo.buildProfile === "development" ? " · development build" : "")
    : "Starting…";
  const buildTitle = appInfo
    ? [appInfo.name + " " + appInfo.version, appInfo.commit && "Commit " + appInfo.commit, appInfo.branch && "Branch " + appInfo.branch,
      appInfo.buildProfile && (appInfo.buildProfile === "development" ? "Development build (tauri dev)" : "Release build"),
      appInfo.executable && "Running from " + appInfo.executable].filter(Boolean).join("\n")
    : undefined;
  const editing = !!timeline && !!activeProject;
  const exportBlockedReason = capture.isRecording ? "Stop the recording before exporting." : null;
  const analysisRunning = activeAnalysis !== null && !["completed", "failed", "cancelled", "interrupted", "missing"].includes(activeAnalysis.status);

  return (
    <main className="app-shell" data-theme={themeMode}>
      <header className="topbar">
        <a className="brand" href="#" aria-label="Screenstory home"><span className="brand-mark">S</span><span>screenstory</span></a>
        <div className="topbar-right">
          <button
            className="theme-toggle"
            type="button"
            aria-label={themeMode === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={() => setThemeMode((current) => current === "dark" ? "light" : "dark")}
          >{themeMode === "dark" ? "☀ Light mode" : "☾ Dark mode"}</button>
          <button className="theme-toggle" type="button" onClick={() => void openStorageSettings()} disabled={storageBusy}>Storage location</button>
          <span className="version" title={buildTitle} aria-label="Build">{buildLabel}</span>
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar">
          <div className="sidebar-heading"><span className="eyebrow">YOUR WORKSPACE</span><button className="icon-button" onClick={() => { if (!editing) setShowCreate((value) => !value); }} aria-label="Add project" disabled={busy || capture.isRecording || renderInProgress || editing}>＋</button></div>
          <button className={"nav-item " + (!activeProject ? "selected" : "")} disabled={editing} onClick={() => { if (!capture.isRecording) { setActiveProject(null); setRecordings([]); } }}>
            <span className="nav-icon">⌂</span> Overview
          </button>
          <div className="project-list-heading">PROJECTS <span>{projects.length}</span></div>
          {projects.length === 0 && <p className="sidebar-empty">Your projects will appear here.</p>}
          {projects.map((project) => project.available === false ? (
            <div className="project-nav-row unavailable" key={project.id}>
              <span className="project-nav" title={"Folder not available: " + (project.location ?? "")}>
                <span className="project-dot" /><span className="project-nav-name">{project.name}</span><span className="project-count">offline</span>
              </span>
              <button className="icon-button" onClick={() => void forgetProject(project)} disabled={busy || editing}
                aria-label={"Remove " + project.name + " from the list"} title="Remove from the list (deletes no files)">−</button>
            </div>
          ) : (
            <div className="project-nav-row" key={project.id}>
              <button className={"project-nav " + (activeProject?.id === project.id ? "selected" : "")}
                onClick={() => void openProject(project)} disabled={busy || capture.isRecording || renderInProgress || editing} title={project.name + (project.location ? "\n" + project.location : "")}>
                <span className="project-dot" /><span className="project-nav-name">{project.name}</span><span className="project-count">{project.recordingsCount}</span>
              </button>
              <button className="icon-button danger-icon-button" onClick={() => void deleteProject(project)}
                disabled={busy || capture.isRecording || renderInProgress || editing} aria-label={"Delete project " + project.name}
                title={"Delete project " + project.name}>×</button>
            </div>
          ))}
          <div className="sidebar-bottom"><span className="local-indicator" />Stored on this device</div>
        </aside>

        <section className={"main-content" + (editing ? " editing" : "")}>
          {editing && timeline ? (
            <>
              {error && <div className="alert error" role="alert">{error}</div>}
              {notice && <div className="alert success" role="status">{notice}</div>}
              <EditorWorkspace
                timeline={timeline}
                onTimelineChange={(update) => setTimeline((current) => current ? update(current) : current)}
                dirty={timelineDirty}
                saving={timelineBusy}
                renderStatus={renderStatus}
                exportCompletion={exportCompletion}
                onDismissExportCompletion={() => setExportCompletion(null)}
                onOpenExportFolder={(runId) => void openExportFolder(runId)}
                exportBusy={renderBusy}
                exportBlockedReason={exportBlockedReason}
                onSave={() => void saveTimeline()}
                onRevert={() => void reloadTimeline()}
                onExport={() => void startExport()}
                onCancelExport={() => void cancelExport()}
                onClose={closeEditor}
                onError={(message) => { setNotice(null); setError(message); }}
              />
            </>
          ) : (<>
          <div className="page-heading">
            <div><div className="eyebrow">SCREENSTORY STUDIO</div><h1>{activeProject ? activeProject.name : "Create a clear story."}</h1>
              <p>{activeProject ? "Record a workflow, let AI find the key moments, then polish the video in the editor." : "Capture your workflow locally, then turn it into a tutorial."}</p></div>
            {!activeProject && <button className="primary-button" onClick={() => setShowCreate(true)}>＋ New project</button>}
          </div>
          {showStorageSettings && storageLocation && (
            <section className="analysis-settings storage-settings" aria-label="Storage location settings">
              <div className="section-heading">
                <div><span className="eyebrow">STORAGE</span><h2>Where projects are saved</h2></div>
                <button className="text-button" type="button" onClick={() => setShowStorageSettings(false)}>Close</button>
              </div>
              <div className="credential-form">
                <strong>New projects are saved in</strong>
                <code className="storage-path">{storageLocation.path}</code>
                {!storageLocation.pathAvailable && <p className="inline-warning" role="alert">This folder is not available right now — the drive may be disconnected. Connect it, or choose another folder, before creating a project.</p>}
                <button className="secondary-button" type="button" onClick={() => void chooseStorageLocation()} disabled={storageBusy || busy || capture.isRecording || renderInProgress}>
                  {storageBusy ? "Checking folder…" : "Choose a different folder…"}
                </button>
                <small>Changing this folder only affects projects you create from now on. Existing projects are never moved, copied or deleted, and they stay in your project list.</small>
              </div>
              {storageLocation.projectFolders.length > 0 && (
                <div className="credential-form">
                  <strong>Your existing projects are in</strong>
                  <ul className="storage-folder-list">
                    {storageLocation.projectFolders.map((folder) => (
                      <li key={folder.path}>
                        <code className="storage-path">{folder.path}</code>
                        <span>{folder.projectCount} {folder.projectCount === 1 ? "project" : "projects"}{folder.available ? "" : " · not connected"}</span>
                      </li>
                    ))}
                  </ul>
                  <small>Open any of them from the project list on the left. Hover over a project to see its folder.</small>
                </div>
              )}
            </section>
          )}
          {error && <div className="alert error" role="alert">{error}</div>}
          {exportCompletion && (
            <div className="alert success export-completion-alert" role="status">
              <span>
                <strong>Export completed successfully.</strong>{" "}
                <code title={exportCompletion.outputPath ?? undefined}>{exportCompletion.outputFileName}</code>
                {exportCompletion.outputPath ? " · saved to " + exportCompletion.outputPath : ""}
              </span>
              <button type="button" className="secondary-button compact" onClick={() => void openExportFolder(exportCompletion.runId)}>Open folder</button>
              <button type="button" className="text-button" onClick={() => setExportCompletion(null)}>Dismiss</button>
            </div>
          )}
          {!exportCompletion && notice && <div className="alert success" role="status">{notice}</div>}
          {installingDependency && <section className="dependency-install-progress" role="status">
            <strong>Installing {dependencies?.dependencies.find((item) => item.id === installingDependency)?.feature ?? "system dependency"}</strong>
            <p>Follow the administrator authentication prompt. Screenstory will verify the capability after APT finishes.</p>
            <pre>{dependencyInstallOutput.length ? dependencyInstallOutput.join("\n") : "Waiting for the system package manager…"}</pre>
          </section>}
          {showCreate && (
            <form className="create-card" onSubmit={createProject}>
              <div><span className="eyebrow">NEW PROJECT</span><h2>Name your workspace</h2></div>
              <input autoFocus value={projectName} onChange={(event) => setProjectName(event.target.value)} maxLength={80}
                placeholder="e.g. Customer onboarding" aria-label="Project name" />
              <div className="form-actions">
                <button type="button" className="secondary-button" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={busy || !projectName.trim()}>{busy ? "Creating…" : "Create project"}</button>
              </div>
            </form>
          )}

          {!activeProject ? (
            <div className="welcome-grid">
              <div className="hero-card">
                <div className="hero-copy"><span className="eyebrow">FROM WORKFLOW TO TUTORIAL</span>
                  <h2>Start with a recording.<br /><span>Build something useful.</span></h2>
                  <p>Create a project to keep recordings, analysis, and tutorial assets together in one local workspace.</p>
                  <button className="primary-button" onClick={() => setShowCreate(true)}>Create your first project <span>→</span></button>
                </div>
                <div className="hero-art" aria-hidden="true"><div className="screen-frame"><div className="screen-top"><i /><i /><i /></div>
                  <div className="screen-body"><div className="screen-side" /><div className="screen-lines"><i /><i /><i /><b /></div></div><div className="play-mark">▶</div></div></div>
              </div>
              <div className="feature-card"><div className="feature-icon">◉</div><h3>Record</h3><p>Capture your screen locally. Your original recording never leaves this computer unless you choose AI analysis.</p></div>
              <div className="feature-card"><div className="feature-icon">✦</div><h3>Analyze</h3><p>AI finds the key moments, suggests zooms and writes step-by-step instructions you can review.</p></div>
              <div className="feature-card"><div className="feature-icon">▤</div><h3>Edit & export</h3><p>Polish zooms and captions on a timeline with a live preview, then export an MP4.</p></div>
            </div>
          ) : (
            <div className="project-view">
              <section className="record-card">
                <div className="record-card-heading"><div><span className="eyebrow">RECORD</span><h2>Capture your workflow</h2><p>Full desktop or a single window · 30 FPS · MP4</p></div>
                  <span className={"recording-state " + (capture.isRecording ? "live" : "")}><i />{capture.isRecording ? "RECORDING" : "READY"}</span></div>
                <div className="capture-source-picker">
                  <div className="capture-source-heading">
                    <label htmlFor="capture-source">Capture source</label>
                    <button type="button" className="text-button" onClick={() => void refreshCaptureSources().catch((reason) => setError(friendlyError(reason)))} disabled={capture.isRecording || busy}>
                      Refresh sources
                    </button>
                  </div>
                  <select id="capture-source" value={selectedCaptureSourceId}
                    onChange={(event) => setSelectedCaptureSourceId(event.target.value)}
                    disabled={capture.isRecording || busy || loading || availableCaptureSources.length === 0}>
                    {captureSources.length === 0 && <option value="">No capture sources detected</option>}
                    {captureSources.map((source) => (
                      <option key={source.id} value={source.id} disabled={!source.isAvailable}>
                        {source.name}{source.appHint ? " · " + source.appHint : ""}{source.isMinimized ? " · minimized" : ""}
                      </option>
                    ))}
                  </select>
                  {captureSources.some((source) => source.backend === "portal-pipewire") && <p className="capture-source-note">This desktop is using Wayland. Portal/PipeWire recording is not enabled in this build yet.</p>}
                  {captureSources.length > 0 && availableCaptureSources.length === 0 && <p className="capture-source-note">No supported X11 capture source is currently available.</p>}
                  <p className="capture-source-note">Window geometry is fixed when recording starts. If the selected window closes, minimizes, or resizes, Screenstory finalizes the captured portion.</p>
                </div>
                <div className="capture-preview"><div className="capture-window"><div className="capture-window-top"><span /><span /><span /></div>
                  <div className="capture-center"><span className={"capture-pulse " + (capture.isRecording ? "active" : "")} />
                    <strong>{capture.isRecording ? formatDuration(elapsedSeconds) : "Ready when you are"}</strong>
                    <small>{capture.isRecording ? capture.fileName : (selectedCaptureSource?.name ?? "Choose a capture source above.")}</small></div></div></div>
                <div className="record-controls">
                  {capture.isRecording ? <button className="stop-button" onClick={() => void stopRecording()} disabled={busy}><span className="stop-square" />{busy ? "Finalizing MP4…" : "Stop & save"}</button>
                    : <button className="record-button" onClick={() => void startRecording()} disabled={busy || loading || !selectedCaptureSource?.isAvailable}><span className="record-circle" />{busy ? "Starting…" : ffmpeg?.status === "missing" ? "Set up & start recording" : "Start recording"}</button>}
                  <span className="record-hint">{capture.isRecording ? "Keep Screenstory open until the MP4 is finalized." : "Recording begins after you press Start. Nothing is captured before then."}</span>
                </div>
              </section>

              <section className="recordings-card"><div className="section-heading"><div><span className="eyebrow">RECORDINGS</span><h2>Your videos</h2></div><span className="count-pill">{recordings.length}</span></div>
                {loading ? <div className="recordings-empty" role="status"><span className="empty-video-icon">…</span><strong>Loading recordings…</strong><p>Reading the recordings saved with this project.</p></div>
                  : recordings.length === 0 ? <div className="recordings-empty"><span className="empty-video-icon">▹</span><strong>No recordings yet</strong><p>Your saved desktop recordings will appear here.</p></div>
                  : <div className="recording-list">{recordings.map((recording) => <div className="recording-row" key={recording.id}>
                    <div className="recording-file-icon" aria-hidden="true">MP4</div>
                    <div className="recording-details"><strong title={recording.fileName}>{recording.fileName}</strong><span>{formatDate(recording.createdAt)} · {formatDuration(recording.durationSeconds)}{recording.captureSourceName ? " · " + recording.captureSourceName : ""}</span></div>
                    <div className="recording-actions">
                      {recording.hasTimeline
                        ? <button className="primary-button compact" onClick={() => void openTimeline(recording)} disabled={timelineBusy || busy}>Open editor</button>
                        : <span className="timeline-missing" title="Analyze the recording with AI to create an editable timeline.">Not analyzed yet</span>}
                      <button className="analysis-button" onClick={() => void startAnalysis(recording)} disabled={analysisBusy || busy || capture.isRecording || analysisRunning}>{recording.hasTimeline ? "Analyze again" : "Analyze with AI"}</button>
                      <button className="delete-recording-button" onClick={() => void deleteRecording(recording)} disabled={busy || capture.isRecording || renderInProgress} aria-label={"Delete recording " + recording.fileName} title="Delete recording and its related data">Delete</button>
                    </div>
                  </div>)}</div>}
              </section>

              {activeAnalysis && (
                <section className="analysis-progress-card">
                  <div className="section-heading"><div><span className="eyebrow">AI ANALYSIS</span><h2>{activeAnalysis.sourceFileName}</h2></div><span className={"analysis-status-pill " + activeAnalysis.status}>{ANALYSIS_STATUS_LABELS[activeAnalysis.status] ?? activeAnalysis.status.replaceAll("_", " ")}</span></div>
                  {activeAnalysis.status === "extracting_frames" && <>
                    <p>Preparing up to 30 representative frames locally (roughly one per second). The original MP4 stays on this device.</p>
                    <div className="progress-track"><span style={{ width: activeAnalysis.totalFrames ? (activeAnalysis.completedFrames / activeAnalysis.totalFrames * 100) + "%" : "4%" }} /></div>
                    <small>{activeAnalysis.completedFrames} / {activeAnalysis.totalFrames || "…"} frames extracted</small>
                  </>}
                  {activeAnalysis.status === "awaiting_cloud_consent" && <>
                    <p>Local frame preparation is complete. No data has been sent yet.</p>
                    <div className="consent-details"><strong>Transfer review</strong><span>Provider: Google Gemini</span><span>Primary model: {activeAnalysis.primaryModel}</span>{activeAnalysis.primaryModel === "gemini-3.1-pro-preview" && <span>Billing: paid Gemini API tier required; not included in the Free tier.</span>}<span>Fallback model: {activeAnalysis.automaticFallback ? activeAnalysis.fallbackModel : "Disabled"}</span><span>Recording: {activeAnalysis.sourceFileName} · {formatDuration(activeAnalysis.durationSeconds ?? 0)}</span><span>Sampled frames: {activeAnalysis.completedFrames} · {(activeAnalysis.totalBytes / (1024 * 1024)).toFixed(2)} MiB</span><span>Workflow text: {activeAnalysis.workflowDescription.trim() ? "Included" : "None"}</span><b>Only sampled frames and the optional text are sent. The original MP4 is not uploaded.</b><small>Frames can still contain private information. Automatic redaction is not guaranteed.</small></div>
                    <div className="analysis-actions"><button className="primary-button" onClick={() => void sendAnalysisToGemini()} disabled={!geminiKeyConfigured || analysisBusy}>Approve & send frames to Gemini</button><button className="secondary-button" onClick={() => void cancelAnalysis()}>Cancel run</button></div>
                    {!geminiKeyConfigured && <small>Save a Gemini API key in AI settings below before approving the transfer.</small>}
                  </>}
                  {activeAnalysis.status === "sending_to_provider" && <>
                    <p>
                      {activeAnalysis.model !== activeAnalysis.primaryModel
                        ? "The primary model was unavailable. Screenstory is trying the fallback model " + activeAnalysis.model + "."
                        : "Gemini is reviewing the approved sample frames and preparing evidence-linked tutorial steps."}
                    </p>
                    <div className="progress-track"><span className="indeterminate" /></div>
                    <button className="secondary-button" onClick={() => void cancelAnalysis()}>Cancel analysis</button>
                  </>}
                  {activeAnalysis.status === "completed" && analysisDraft && <>
                    <div className="draft-summary"><strong>AI review ready</strong><p>{analysisDraft.summary}</p><div className="draft-counts"><span>{analysisDraft.steps.length} key moments</span><span>{analysisDraft.zoomSuggestions.length} zoom suggestions</span></div></div>
                    <small>Generated with Google Gemini · {activeAnalysis.model}</small>
                    {analysisDraft.warnings.length > 0 && <div className="inline-warning" role="status"><strong>Some optional enhancements were omitted</strong><ul>{analysisDraft.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>The tutorial steps are still available for review.</div>}
                    <div className="analysis-actions"><button className="primary-button" onClick={() => void createEditableTimeline()} disabled={timelineBusy}>Open in editor</button><small>Key moments become steps on the timeline, with zoom suggestions you can apply or reject. Your recording is never changed.</small></div>
                  </>}
                  {activeAnalysis.status === "failed" && <div className="inline-warning">
                    Analysis failed ({activeAnalysis.errorCode ?? "unknown error"}). Your original recording is unchanged. You can start another run.
                    {activeAnalysis.errorCode === "GEMINI_SERVER_ERROR" && <p>Google Gemini is temporarily unavailable. Screenstory followed Google's Retry-After instruction, but Gemini remained unavailable after automatic retries. Your original recording is unchanged. Please try again later.</p>}
                    {activeAnalysis.errorCode === "GEMINI_RETRY_DEFERRED" && <p>Google requested a retry delay longer than Screenstory's 60-second automatic retry window, or sent a delay value Screenstory could not safely interpret. Screenstory stopped instead of retrying early. Please try again later.</p>}
                    {activeAnalysis.errorCode === "GEMINI_MODELS_UNAVAILABLE" && <p>Both the primary Gemini model and its approved fallback returned server errors after retries. The sampled frames remain in this project. Please try again later or choose another primary model.</p>}
                    {["GEMINI_SERVER_ERROR", "GEMINI_RETRY_DEFERRED", "GEMINI_MODELS_UNAVAILABLE", "ANALYSIS_OUTPUT_INVALID", "ANALYSIS_SCHEMA_UNSUPPORTED", "GEMINI_RESPONSE_INVALID", "GEMINI_RESPONSE_EMPTY"].includes(activeAnalysis.errorCode ?? "") && activeProject && <p>Local provider diagnostics are saved at <code>{(activeProject.location ?? "<project folder>") + "/analysis/" + activeAnalysis.runId + "/provider-errors.jsonl"}</code>. The output-validation entries contain model, stage, and validation reason only; they do not include screenshots, workflow text, or the generated tutorial body. Share that file for diagnosis; never share your API key.</p>}
                  </div>}
                  {activeAnalysis.status === "cancelled" && <p>Analysis cancelled. Your original recording is unchanged.</p>}
                </section>
              )}

              <details className="analysis-settings ai-settings" open={!geminiKeyConfigured || undefined}>
                <summary className="section-heading"><div><span className="eyebrow">AI SETTINGS</span><h2>Gemini analysis</h2></div>
                  <span className={geminiKeyConfigured ? "credential-pill ready" : "credential-pill"}>{geminiKeyConfigured ? "READY" : "SETUP REQUIRED"}</span></summary>
                {!geminiKeyConfigured ? (
                  <div className="credential-form">
                    <p>Your key is stored in the Linux desktop credential store, not in the project or a plain-text file.</p>
                    {!credentialStoreAvailable && <p className="inline-warning">The desktop credential store could not be reached. Unlock your keyring and restart Screenstory.</p>}
                    <div className="credential-input-row">
                      <input type="password" autoComplete="off" value={geminiKeyInput} onChange={(event) => setGeminiKeyInput(event.target.value)} placeholder="Paste your Gemini API key" aria-label="Gemini API key" />
                      <button className="secondary-button" onClick={() => void saveGeminiKey()} disabled={analysisBusy || geminiKeyInput.trim().length < 20}>Save key</button>
                    </div>
                    <small>Create a key in Google AI Studio. Screenstory does not send anything until you approve the analysis request.</small>
                  </div>
                ) : (
                  <div className="credential-form saved-credential">
                    <p>Your Gemini key is stored securely in the desktop credential store.</p>
                    <button className="text-button" onClick={() => void deleteGeminiKey()} disabled={analysisBusy}>Remove API key</button>
                  </div>
                )}
                <div className="gemini-model-settings">
                  <label className="field-label" htmlFor="gemini-primary-model">Primary Gemini model</label>
                  <select
                    id="gemini-primary-model"
                    aria-label="Primary Gemini model"
                    value={geminiModelSettings.primaryModel}
                    disabled={geminiSettingsBusy || analysisBusy}
                    onChange={(event) => void saveGeminiModelSettings(event.target.value, geminiModelSettings.automaticFallback)}
                  >
                    <option value="gemini-3.6-flash">Gemini 3.6 Flash</option>
                    <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                    <option value="gemini-3.1-pro-preview">Gemini 3.1 Pro Preview — paid API tier</option>
                  </select>
                  <label className="gemini-fallback-toggle">
                    <input
                      type="checkbox"
                      checked={geminiModelSettings.automaticFallback}
                      disabled={geminiSettingsBusy || analysisBusy}
                      onChange={(event) => void saveGeminiModelSettings(geminiModelSettings.primaryModel, event.target.checked)}
                    />
                    Automatically switch models after server errors
                  </label>
                  <small>
                    {geminiModelSettings.automaticFallback && geminiModelSettings.fallbackModel
                      ? "Fallback: " + geminiModelSettings.fallbackModel + ". It runs only after the primary model exhausts retries with HTTP 5xx errors. HTTP 429, network, authentication, and invalid-request errors do not trigger fallback."
                      : "Automatic fallback is disabled. Analysis uses only the selected primary model."}
                    {" "}Settings are saved with this project.
                  </small>
                </div>
                <label className="field-label" htmlFor="workflow-description">Optional workflow context</label>
                <textarea id="workflow-description" value={workflowDescription} maxLength={2000} onChange={(event) => setWorkflowDescription(event.target.value)} placeholder="Describe what this workflow is meant to accomplish. This is context for Gemini, not proof of what happened." />
                <div className="language-row"><label className="field-label" htmlFor="analysis-language">Tutorial language</label>
                  <select id="analysis-language" value={analysisLanguage} onChange={(event) => setAnalysisLanguage(event.target.value as "auto" | "en" | "ar")}>
                    <option value="auto">Automatic</option><option value="en">English</option><option value="ar">العربية</option>
                  </select>
                </div>
              </details>
            </div>
          )}
          {loading && <div className="loading-line">Loading your local workspace…</div>}
          </>)}
        </section>
      </div>
      <footer className="statusbar"><span><i className="status-dot ready" />{appInfo ? "Native core connected" : "Connecting to native core…"}</span>
        <span>{activeProject ? (activeProject.location ? activeProject.location : "Project · " + activeProject.recordingsCount + " recordings") : "Local-first · Your files stay on this device"}</span></footer>
    </main>
  );
}

const ANALYSIS_STATUS_LABELS: Record<string, string> = {
  extracting_frames: "Preparing frames",
  awaiting_cloud_consent: "Waiting for your approval",
  sending_to_provider: "Analyzing",
  validating_output: "Checking results",
  completed: "Ready",
  failed: "Failed",
  cancelled: "Cancelled",
};
