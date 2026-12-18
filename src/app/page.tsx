"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity, AlertTriangle, Bell, Beaker, CalendarDays, Cpu, Database, Download,
  Droplets, Expand, FileText, FlaskConical, Gauge, History, LayoutDashboard,
  Menu, Minus, Pause, Play, Plus, Radio, RefreshCw, Settings, ShieldCheck,
  SlidersHorizontal, Usb, Wifi, X,
} from "lucide-react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart,
  ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import { calculateGlass, DEFAULT_GLASS_SETTINGS, GlassSettings, waterStatus } from "@/lib/calculations";
import { accuracyMetrics, linearRegression, mean, standardDeviation } from "@/lib/statistics";
import { MeasurementRecord, readRecords, writeRecords } from "@/lib/storage";
import { clamp } from "@/lib/calculations";
import { exponentialMovingAverage, medianFilter, movingAverage } from "@/lib/signalProcessing";

const GlassDigitalTwin = dynamic(() => import("@/components/GlassDigitalTwin"), { ssr: false });

type Section =
  | "Overview" | "Live Monitoring" | "Water Analytics" | "Historical Data"
  | "Research & Experimental Evaluation" | "Calibration Laboratory"
  | "Signal Processing" | "Alerts & Notifications" | "Device Management"
  | "System Configuration" | "About Project";

interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}
interface SerialNavigator { requestPort(): Promise<SerialPortLike> }

const navItems: { label: Section; icon: typeof LayoutDashboard }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Live Monitoring", icon: Activity },
  { label: "Water Analytics", icon: Gauge },
  { label: "Historical Data", icon: History },
  { label: "Research & Experimental Evaluation", icon: FlaskConical },
  { label: "Calibration Laboratory", icon: Beaker },
  { label: "Signal Processing", icon: SlidersHorizontal },
  { label: "Alerts & Notifications", icon: Bell },
  { label: "Device Management", icon: Cpu },
  { label: "System Configuration", icon: Settings },
  { label: "About Project", icon: Droplets },
];

const timeLabel = (date = new Date()) =>
  date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export default function Home() {
  const [section, setSection] = useState<Section>("Overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mode, setMode] = useState<"hardware" | "simulation">("simulation");
  const [paused, setPaused] = useState(false);
  const [distanceCm, setDistanceCm] = useState(9);
  const [settings, setSettings] = useState<GlassSettings>(DEFAULT_GLASS_SETTINGS);
  const [clock, setClock] = useState<Date | null>(null);
  const [connection, setConnection] = useState<"disconnected" | "connecting" | "connected">("disconnected");
  const [serialPreview, setSerialPreview] = useState("Waiting for serial data...");
  const [serialError, setSerialError] = useState("");
  const [lastReading, setLastReading] = useState<Date | null>(null);
  const [records, setRecords] = useState<MeasurementRecord[]>([]);
  const [chartPaused, setChartPaused] = useState(false);
  const [frozenChartData, setFrozenChartData] = useState<{ time: string; percentage: number; height: number; volume: number; distance: number }[]>([]);
  const [toast, setToast] = useState("");
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const simulationTargetDistance = useRef(9);

  useEffect(() => {
    const stored = localStorage.getItem("smart-aqua-glass-settings");
    if (stored) {
      try { setSettings({ ...DEFAULT_GLASS_SETTINGS, ...JSON.parse(stored) }); } catch { /* defaults remain */ }
    }
    setRecords(readRecords());
  }, []);

  useEffect(() => {
    setClock(new Date());
    const timer = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (mode !== "simulation" || paused) return;
    const timer = window.setInterval(() => {
      setDistanceCm((distance) => {
        const noise = (Math.random() - 0.5) * 0.24;
        const next = simulationTargetDistance.current + noise;
        return Math.min(settings.emptyDistanceCm, Math.max(settings.fullDistanceCm, next));
      });
    }, 2200);
    return () => window.clearInterval(timer);
  }, [mode, paused, settings.emptyDistanceCm, settings.fullDistanceCm]);

  const reading = useMemo(() => calculateGlass(distanceCm, settings), [distanceCm, settings]);
  const status = waterStatus(reading.percentage, settings);

  useEffect(() => {
    if (!reading.valid) return;
    const simulatedReferenceHeight = mode === "simulation"
      ? calculateGlass(simulationTargetDistance.current, settings).waterHeightCm
      : null;
    const record: MeasurementRecord = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      timestamp: new Date().toISOString(),
      experimentId: "SESSION",
      trialId: "LIVE",
      rawDistanceCm: distanceCm,
      filteredDistanceCm: distanceCm,
      referenceHeightCm: simulatedReferenceHeight,
      estimatedHeightCm: reading.waterHeightCm,
      estimatedVolumeMl: reading.volumeMl,
      measurementErrorCm: simulatedReferenceHeight === null ? null : reading.waterHeightCm - simulatedReferenceHeight,
      dataSource: mode,
      referenceSource: simulatedReferenceHeight === null ? undefined : "simulation-setpoint",
      calibrationVersion: "provisional-v1",
    };
    setRecords((current) => {
      const next = [...current.slice(-4999), record];
      writeRecords(next);
      return next;
    });
  }, [distanceCm, reading.valid, reading.waterHeightCm, reading.volumeMl, mode]);

  function saveSettings(next: GlassSettings) {
    setSettings(next);
    localStorage.setItem("smart-aqua-glass-settings", JSON.stringify(next));
    notify("Glass calibration configuration saved");
  }

  function notify(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(""), 3000);
  }

  function setSimulationPercentage(percentage: number) {
    setMode("simulation");
    const span = settings.emptyDistanceCm - settings.fullDistanceCm;
    const target = settings.emptyDistanceCm - (span * percentage) / 100;
    simulationTargetDistance.current = target;
    setDistanceCm(target);
  }

  async function connectSerial() {
    const nav = navigator as Navigator & { serial?: SerialNavigator };
    if (!nav.serial) {
      setSerialError("Web Serial is unavailable. Use Chrome or Edge over localhost or HTTPS.");
      notify("Browser does not support Web Serial");
      return;
    }
    try {
      setConnection("connecting");
      setSerialError("");
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: settings.baudRate });
      portRef.current = port;
      setConnection("connected");
      setMode("hardware");
      if (!port.readable) throw new Error("Selected serial port has no readable stream.");
      const reader = port.readable.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          let newline = buffer.indexOf("\n");
          while (newline >= 0) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            newline = buffer.indexOf("\n");
            if (!line) continue;
            setSerialPreview(line);
            try {
              const packet = JSON.parse(line) as { distance_cm?: number };
              const distance = Number(packet.distance_cm);
              if (!Number.isFinite(distance)) throw new Error("Missing numeric distance_cm");
              if (distance < settings.fullDistanceCm - 1 || distance > settings.emptyDistanceCm + 2) {
                setSerialError(`Rejected physically invalid distance: ${distance} cm`);
                continue;
              }
              setDistanceCm(distance);
              setLastReading(new Date());
              setSerialError("");
            } catch (error) {
              setSerialError(error instanceof Error ? `Malformed serial message: ${error.message}` : "Malformed serial message");
            }
          }
        }
      }
    } catch (error) {
      setConnection("disconnected");
      setSerialError(error instanceof Error ? error.message : "Unable to open serial port");
    }
  }

  async function disconnectSerial() {
    try {
      await readerRef.current?.cancel();
      readerRef.current = null;
      await portRef.current?.close();
      portRef.current = null;
      setConnection("disconnected");
      setMode("simulation");
      notify("Arduino disconnected");
    } catch (error) {
      setSerialError(error instanceof Error ? error.message : "Unable to disconnect");
    }
  }

  function exportCsv() {
    const rows = [
      ["timestamp", "experiment_id", "trial_id", "raw_distance_cm", "filtered_distance_cm", "reference_height_cm", "estimated_height_cm", "estimated_volume_ml", "measurement_error_cm", "data_source", "calibration_version"],
      ...records.map((record) => [record.timestamp, record.experimentId, record.trialId, record.rawDistanceCm, record.filteredDistanceCm, record.referenceHeightCm ?? "", record.estimatedHeightCm, record.estimatedVolumeMl, record.measurementErrorCm ?? "", record.dataSource, record.calibrationVersion]),
    ];
    downloadText(rows.map((row) => row.join(",")).join("\n"), "smart-aqua-experimental-readings.csv", "text/csv");
  }

  function downloadText(content: string, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  }

  const liveRecords = records.filter((record) => record.dataSource === mode).slice(-80);
  const chartData = liveRecords.map((record) => ({
    time: new Date(record.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    percentage: record.estimatedHeightCm / settings.internalHeightCm * 100,
    height: record.estimatedHeightCm,
    volume: record.estimatedVolumeMl,
    distance: record.rawDistanceCm,
  }));
  const displayedChartData = chartPaused ? frozenChartData : chartData;
  function toggleChartPause() {
    if (!chartPaused) setFrozenChartData(chartData);
    setChartPaused((current) => !current);
  }

  return (
    <div className="app-shell">
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand"><div className="brand-mark"><Droplets size={21} /></div><div><strong>SMART AQUA</strong><span>MONITOR</span></div></div>
        <nav className="nav-list" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} className={section === item.label ? "nav-item active" : "nav-item"} onClick={() => { setSection(item.label); setSidebarOpen(false); }}>
                <Icon size={17} /><span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="sidebar-status"><div><span className={`dot ${connection === "connected" ? "green" : "red"}`} />Arduino UNO <b>{connection}</b></div><div><ShieldCheck size={14} />System operational</div><small>Research Edition 3.0</small></div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button><div><p>Scientific Monitoring Platform</p><h1>{section}</h1></div></div>
          <div className="topbar-actions">
            <div className="clock"><CalendarDays size={15} /><span>{clock?.toLocaleDateString([], { month: "short", day: "2-digit", year: "numeric" })}</span><strong>{clock?.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong></div>
            <div className={`connection-pill ${connection}`}><span />{connection === "connected" ? "Hardware Connected" : connection === "connecting" ? "Connecting" : "Hardware Disconnected"}</div>
            <button className="icon-button" aria-label="Notifications" onClick={() => setSection("Alerts & Notifications")}><Bell size={18} /><i /></button>
            <button className="icon-button" aria-label="Settings" onClick={() => setSection("System Configuration")}><Settings size={18} /></button>
            <button className="avatar" aria-label="User profile">RP</button>
          </div>
        </header>

        <div className="content">
          {(section === "Overview" || section === "Live Monitoring") && (
            <>
              <section className="mode-row">
                <div className="mode-switch"><button className={mode === "hardware" ? "active" : ""} onClick={() => { if (connection !== "connected") notify("Connect Arduino from Device Management"); }}><Radio size={14} />LIVE HARDWARE</button><button className={mode === "simulation" ? "active" : ""} onClick={() => setMode("simulation")}><Activity size={14} />SIMULATION</button></div>
                <div className="mode-tools">{mode === "simulation" && <span className="data-tag">SIMULATED DATA</span>}<span className="calibration-tag">Provisional calibration v1</span><button className="tool-button" onClick={toggleFullscreen}><Expand size={15} />Full Screen</button><button className="tool-button" onClick={exportCsv}><Download size={15} />Export CSV</button></div>
              </section>

              <div className="status-strip">
                <div><Cpu size={16} /><span>Arduino UNO</span><strong className={connection === "connected" ? "green-text" : "red-text"}>{connection}</strong></div>
                <div><Activity size={16} /><span>Monitoring Mode</span><strong>{mode === "simulation" ? "Simulation" : "Hardware"}</strong></div>
                <div><Beaker size={16} /><span>Calibration</span><strong>Provisional v1</strong></div>
                <div><Wifi size={16} /><span>Last Update</span><strong>{lastReading ? timeLabel(lastReading) : mode === "simulation" ? "Live simulation" : "No hardware data"}</strong></div>
              </div>

              <section className="hero-grid">
                <div className="glass-card card">
                  <div className="card-heading"><div><span className="eyebrow">EXPERIMENTAL DIGITAL TWIN</span><h2>Small Glass Vessel</h2></div><div className={`tank-state ${status.severity}`}><span />{status.label}</div></div>
                  <div className="glass-stage">
                    <GlassDigitalTwin percentage={reading.valid ? reading.percentage : 0} distanceCm={reading.valid ? reading.distanceCm : distanceCm} />
                  </div>
                  <div className="glass-summary">
                    <div><span>Water Height</span><strong>{reading.waterHeightCm.toFixed(1)} cm</strong></div>
                    <div><span>Water Volume</span><strong>{reading.volumeMl.toFixed(0)} mL</strong></div>
                    <div><span>Remaining</span><strong>{reading.remainingMl.toFixed(0)} mL</strong></div>
                  </div>
                </div>

                <aside className="control-card card">
                  <div className="card-heading"><div><span className="eyebrow">SIMULATION CONTROL</span><h2>Experimental Fluid</h2></div><span className="live-badge"><i />Live</span></div>
                  <div className="control-level"><Gauge size={20} /><div><strong>{reading.percentage.toFixed(1)}%</strong><span>Filled by active calculation</span></div></div>
                  <div className="percentage-control"><label><span>Set fill level</span><strong>{reading.percentage.toFixed(0)}%</strong></label><input aria-label="Set water percentage" type="range" min="0" max="100" value={reading.percentage} onChange={(event) => setSimulationPercentage(Number(event.target.value))} /></div>
                  <div className="flow-controls"><button onClick={() => setSimulationPercentage(clamp(reading.percentage - 5, 0, 100))}><Minus size={18} /><span>Decrease</span></button><button onClick={() => setSimulationPercentage(clamp(reading.percentage + 5, 0, 100))}><Plus size={18} /><span>Increase</span></button></div>
                  <div className="control-actions"><button onClick={() => setPaused((value) => !value)}>{paused ? <Play size={16} /> : <Pause size={16} />}{paused ? "Resume" : "Pause"} simulation</button><button onClick={() => { setPaused(false); setSimulationPercentage(60); }}><RefreshCw size={16} />Reset glass</button></div>
                  <div className="signal-box"><div><Usb size={16} /><span>{mode === "simulation" ? "Illustrative data engine" : "Arduino USB serial"}</span></div><strong>{mode === "simulation" ? "Clearly labeled simulation" : connection}</strong></div>
                </aside>
              </section>

              <section className="metrics-grid">
                <MetricCard icon={<Droplets />} title="Water Level" value={`${reading.waterHeightCm.toFixed(1)} cm`} detail={`${reading.percentage.toFixed(1)}% filled`} status={status.label} progress={reading.percentage} tone="cyan" />
                <MetricCard icon={<Gauge />} title="Water Volume" value={`${reading.volumeMl.toFixed(0)} mL`} detail={`${reading.remainingMl.toFixed(0)} mL remaining`} status={`of ${settings.usableVolumeMl.toFixed(0)} mL`} progress={reading.percentage} tone="blue" />
                <MetricCard icon={<Radio />} title="Ultrasonic Distance" value={`${reading.distanceCm.toFixed(1)} cm`} detail="HC-SR04 raw range" status={reading.valid ? "Valid calibrated range" : "Invalid reading"} progress={reading.valid ? 100 : 0} tone="amber" />
                <MetricCard icon={<ShieldCheck />} title="System Status" value={mode === "hardware" ? connection : "Simulation"} detail={lastReading ? `Updated ${timeLabel(lastReading)}` : "Demonstration stream"} status={serialError ? "Communication error" : "No unlisted hardware"} progress={100} tone="green" />
              </section>

              <TelemetryChart data={displayedChartData} paused={chartPaused} setPaused={toggleChartPause} />
            </>
          )}

          {section === "Water Analytics" && <WaterAnalytics records={records.filter((record) => record.dataSource === mode)} settings={settings} source={mode} />}
          {section === "Historical Data" && <HistoricalPage records={records} onExport={exportCsv} />}
          {section === "Research & Experimental Evaluation" && <ResearchPage records={records} settings={settings} source={mode} current={reading} />}
          {section === "Calibration Laboratory" && <CalibrationPage settings={settings} onSave={saveSettings} />}
          {section === "Signal Processing" && <SignalPage records={records} source={mode} />}
          {section === "Alerts & Notifications" && <AlertsPage serialError={serialError} connection={connection} distanceValid={reading.valid} />}
          {section === "Device Management" && <DevicePage connection={connection} settings={settings} preview={serialPreview} error={serialError} onConnect={connectSerial} onDisconnect={disconnectSerial} />}
          {section === "System Configuration" && <SettingsPage settings={settings} onSave={saveSettings} />}
          {section === "About Project" && <AboutPage />}
        </div>
      </main>
      {toast && <div className="toast"><ShieldCheck size={17} />{toast}</div>}
    </div>
  );
}

function MetricCard({ icon, title, value, detail, status, progress, tone }: { icon: React.ReactNode; title: string; value: string; detail: string; status: string; progress: number; tone: string }) {
  return <article className="metric-card card"><div className={`metric-icon ${tone}`}>{icon}</div><div className="metric-heading"><span>{title}</span><strong>{value}</strong></div><p>{detail}</p><div className="metric-progress"><span style={{ width: `${clamp(progress, 0, 100)}%` }} /></div><div className={`metric-status ${tone}`}><i />{status}</div></article>;
}

function TelemetryChart({ data, paused, setPaused }: { data: { time: string; percentage: number; height: number; volume: number; distance: number }[]; paused: boolean; setPaused: () => void }) {
  const [metric, setMetric] = useState("percentage");
  const [window, setWindow] = useState("1m");
  const displayed = metric === "height" ? "height" : metric === "volume" ? "volume" : metric === "distance" ? "distance" : "percentage";
  return (
    <section className="chart-card card">
      <div className="card-heading"><div><span className="eyebrow">LIVE TELEMETRY</span><h2>Experimental Level Trend</h2></div><div className="chart-controls"><select value={metric} onChange={(event) => setMetric(event.target.value)}><option value="percentage">Water percentage</option><option value="height">Water height</option><option value="volume">Water volume</option><option value="distance">Sensor distance</option></select><div className="time-filters">{["1m", "5m", "15m", "1h", "24h"].map((item) => <button key={item} className={window === item ? "active" : ""} onClick={() => setWindow(item)}>{item}</button>)}</div><button className="pause-chart" onClick={setPaused}>{paused ? <Play size={14} /> : <Pause size={14} />}{paused ? "Resume" : "Pause"}</button></div></div>
      <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data}><defs><linearGradient id="experimentFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#20d5ec" stopOpacity={0.28} /><stop offset="100%" stopColor="#20d5ec" stopOpacity={0.02} /></linearGradient></defs><CartesianGrid stroke="#213249" strokeDasharray="4 4" vertical={false} /><XAxis dataKey="time" stroke="#7f95ab" tick={{ fill: "#7f95ab", fontSize: 10 }} /><YAxis stroke="#7f95ab" tick={{ fill: "#7f95ab", fontSize: 10 }} /><Tooltip contentStyle={{ background: "#101c2d", border: "1px solid #263953", borderRadius: 8 }} /><Area type="monotone" dataKey={displayed} stroke="#20d5ec" strokeWidth={2.2} fill="url(#experimentFill)" isAnimationActive={!paused} /></AreaChart></ResponsiveContainer></div>
    </section>
  );
}

function WaterAnalytics({ records, settings, source }: { records: MeasurementRecord[]; settings: GlassSettings; source: "hardware" | "simulation" }) {
  const heights = records.filter((record) => record.referenceHeightCm !== null).map((record) => ({ reference: record.referenceHeightCm as number, sensor: record.estimatedHeightCm }));
  const metrics = accuracyMetrics(heights);
  const regression = linearRegression(heights);
  return <div className="page-stack"><PageHeading eyebrow={`DESCRIPTIVE ANALYSIS · ${source.toUpperCase()}`} title="Water Analytics" /><div className="analytics-metrics"><MetricCard icon={<Activity />} title="Session Average" value={`${records.length ? mean(records.map((record) => record.estimatedHeightCm)).toFixed(2) : "0.00"} cm`} detail="Estimated water height" status={source === "simulation" ? "Simulation only" : "Hardware session"} progress={50} tone="cyan" /><MetricCard icon={<Gauge />} title="Peak Volume" value={`${records.length ? Math.max(...records.map((record) => record.estimatedVolumeMl)).toFixed(0) : "0"} mL`} detail="Session maximum" status="Observed in selected source" progress={65} tone="blue" /><MetricCard icon={<ShieldCheck />} title="R Squared" value={metrics.rSquared === null ? "Awaiting Data" : metrics.rSquared.toFixed(4)} detail="Paired reference data" status={source === "simulation" ? "Model only" : "Measured reference pairs"} progress={metrics.rSquared ? metrics.rSquared * 100 : 0} tone="green" /></div><div className="chart-card card"><div className="card-heading"><div><span className="eyebrow">SESSION TELEMETRY</span><h2>Water Height Distribution</h2></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={records.slice(-80).map((record) => ({ time: new Date(record.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), height: record.estimatedHeightCm }))}><CartesianGrid stroke="#213249" strokeDasharray="4 4" vertical={false} /><XAxis dataKey="time" stroke="#7f95ab" /><YAxis stroke="#7f95ab" /><Tooltip contentStyle={{ background: "#101c2d", border: "1px solid #263953" }} /><Area type="monotone" dataKey="height" stroke="#299cff" fill="#299cff" fillOpacity={0.12} /></AreaChart></ResponsiveContainer></div></div><div className="metric-definitions card"><h3>{source === "simulation" ? "Simulation model statistics — not experimental" : "Statistics from paired measurements"}</h3><div><span>MAE</span><strong>{heights.length ? `${metrics.mae.toFixed(3)} cm` : "Awaiting Experimental Data"}</strong></div><div><span>RMSE</span><strong>{heights.length ? `${metrics.rmse.toFixed(3)} cm` : "Awaiting Experimental Data"}</strong></div><div><span>Regression</span><strong>{heights.length ? `y = ${regression.slope.toFixed(4)}x + ${regression.intercept.toFixed(4)}` : "Awaiting Experimental Data"}</strong></div><span>Usable capacity: {settings.usableVolumeMl.toFixed(0)} mL</span></div></div>;
}

function HistoricalPage({ records, onExport }: { records: MeasurementRecord[]; onExport: () => void }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("all");
  const filtered = records.filter((record) => (source === "all" || record.dataSource === source) && (!query || JSON.stringify(record).toLowerCase().includes(query.toLowerCase())));
  function clearSimulation() {
    const hardwareOnly = records.filter((record) => record.dataSource === "hardware");
    writeRecords(hardwareOnly);
  }
  return <div className="page-stack"><PageHeading eyebrow="IMMUTABLE RECORDS" title="Historical Data" /><div className="history-toolbar card"><input placeholder="Search experiment, trial or source..." value={query} onChange={(event) => setQuery(event.target.value)} /><select value={source} onChange={(event) => setSource(event.target.value)}><option value="all">All data sources</option><option value="hardware">Hardware only</option><option value="simulation">Simulation only</option></select><button className="secondary-button" onClick={clearSimulation}>Clear simulation records</button><button className="primary-button" onClick={onExport}><Download size={16} />Export CSV</button></div><div className="table-card card"><table><thead><tr><th>Timestamp</th><th>Experiment</th><th>Trial</th><th>Distance</th><th>Height</th><th>Volume</th><th>Source</th><th>Calibration</th></tr></thead><tbody>{filtered.slice(-100).reverse().map((record) => <tr key={record.id}><td>{new Date(record.timestamp).toLocaleString()}</td><td>{record.experimentId}</td><td>{record.trialId}</td><td>{record.rawDistanceCm.toFixed(2)} cm</td><td>{record.estimatedHeightCm.toFixed(2)} cm</td><td>{record.estimatedVolumeMl.toFixed(1)} mL</td><td><span className={`source-tag ${record.dataSource}`}>{record.dataSource}</span></td><td>{record.calibrationVersion}</td></tr>)}</tbody></table>{filtered.length === 0 && <div className="empty-state">No measurement records match this view.</div>}</div></div>;
}

function PageHeading({ eyebrow, title }: { eyebrow: string; title: string }) {
  return <div className="page-heading"><div><span className="eyebrow">{eyebrow}</span><h2>{title}</h2></div></div>;
}

function ResearchPage({ records, settings, source, current }: {
  records: MeasurementRecord[];
  settings: GlassSettings;
  source: "hardware" | "simulation";
  current: ReturnType<typeof calculateGlass>;
}) {
  const chartNames = [
    ["Sensor Calibration Curve", "Reference height × estimated height", "Regression line and R²"],
    ["Bland–Altman Agreement", "Mean of methods × difference", "Limits of agreement"],
    ["Repeatability by Setpoint", "Reference water height × sensor estimate", "Repeated simulation samples; not experimental"],
    ["Residual Error Analysis", "Reference height × residual", "Zero-error reference"],
    ["Raw vs Filtered Signal", "Time × sensor distance", "Raw, moving, median and EMA"],
    ["Water-Level Telemetry", "Time × level", "Percentage, height, volume and distance"],
    ["Measurement Error Distribution", "Absolute error × frequency", "MAE and standard deviation"],
    ["Communication Performance", "Time × interval", "Latency, missing readings and valid ratio"],
  ];
  const sessionRecords = records.filter((record) => record.dataSource === source).slice(-160);
  const chartRefs = useRef<Record<string, HTMLElement | null>>({});
  const [exportingPdf, setExportingPdf] = useState<string | null>(null);
  const hasData = sessionRecords.length > 0;
  const paired = sessionRecords.filter((record) => record.referenceHeightCm !== null);
  const pairs = paired.map((record) => ({ reference: record.referenceHeightCm as number, sensor: record.estimatedHeightCm }));
  const stats = accuracyMetrics(pairs);
  const regression = linearRegression(pairs);
  const distances = sessionRecords.map((record) => record.rawDistanceCm);
  const moving = movingAverage(distances, 5);
  const medians = medianFilter(distances, 5);
  const exponential = exponentialMovingAverage(distances, 0.35);
  const telemetry = sessionRecords.map((record, index) => ({
    time: new Date(record.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    percentage: (record.estimatedHeightCm / settings.internalHeightCm) * 100,
    height: record.estimatedHeightCm,
    volume: record.estimatedVolumeMl,
    distance: record.rawDistanceCm,
    filtered: moving[index],
    median: medians[index],
    ema: exponential[index],
  }));
  const theoreticalCurve = Array.from({ length: 11 }, (_, index) => ({
    percentage: index * 10,
    height: settings.internalHeightCm * index / 10,
    current: index === Math.round(current.percentage / 10) ? current.waterHeightCm : null,
  }));
  const differences = pairs.map((pair) => pair.sensor - pair.reference);
  const meanDifference = mean(differences);
  const agreement = 1.96 * standardDeviation(differences);
  const blandData = pairs.map((pair) => ({ average: (pair.sensor + pair.reference) / 2, difference: pair.sensor - pair.reference }));
  const residualData = pairs.map((pair) => ({ reference: pair.reference, residual: pair.sensor - pair.reference }));
  const histogram = [0, 0, 0, 0, 0].map((_, index) => {
    const lower = index * 0.5;
    return { band: `${lower.toFixed(1)}–${(lower + 0.5).toFixed(1)}`, count: differences.filter((error) => Math.abs(error) >= lower && Math.abs(error) < lower + 0.5).length };
  });
  function exportChart(name: string) {
    let headers: string[];
    let rows: (string | number | null)[][];
    switch (name) {
      case "Sensor Calibration Curve":
        headers = pairs.length ? ["reference_height_cm", "estimated_height_cm", "regression_estimate_cm"] : ["fill_percentage", "configured_height_cm", "current_modeled_height_cm"];
        rows = pairs.length
          ? pairs.map((point) => [point.reference, point.sensor, regression.slope * point.reference + regression.intercept])
          : theoreticalCurve.map((point) => [point.percentage, point.height, point.current]);
        break;
      case "Bland–Altman Agreement":
        headers = ["pair_mean_cm", "difference_cm"];
        rows = blandData.map((point) => [point.average, point.difference]);
        break;
      case "Repeatability by Setpoint":
        headers = ["setpoint_height_cm", "estimated_height_cm"];
        rows = pairs.map((point) => [point.reference, point.sensor]);
        break;
      case "Residual Error Analysis":
        headers = ["reference_height_cm", "residual_cm"];
        rows = residualData.map((point) => [point.reference, point.residual]);
        break;
      case "Measurement Error Distribution":
        headers = ["absolute_error_band_cm", "count"];
        rows = histogram.map((point) => [point.band, point.count]);
        break;
      case "Communication Performance":
        headers = ["timestamp", "reading_interval_seconds"];
        rows = telemetry.map((point, index) => [
          point.time,
          index ? (new Date(sessionRecords[index].timestamp).getTime() - new Date(sessionRecords[index - 1].timestamp).getTime()) / 1000 : 0,
        ]);
        break;
      case "Raw vs Filtered Signal":
        headers = ["timestamp", "raw_distance_cm", "moving_average_cm", "median_cm", "ema_cm"];
        rows = telemetry.map((point) => [point.time, point.distance, point.filtered, point.median, point.ema]);
        break;
      default:
        headers = ["timestamp", "water_percentage", "water_height_cm", "water_volume_ml", "sensor_distance_cm"];
        rows = telemetry.map((point) => [point.time, point.percentage, point.height, point.volume, point.distance]);
    }
    const escapeCsv = (value: string | number | null) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const csv = `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n")}`;
    const csvUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const csvLink = document.createElement("a");
    csvLink.href = csvUrl;
    csvLink.download = `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.csv`;
    csvLink.click();
    URL.revokeObjectURL(csvUrl);
  }
  async function exportChartPdf(name: string) {
    const chart = chartRefs.current[name];
    if (!chart) {
      window.alert("This chart is not ready to export yet.");
      return;
    }
    const chartSvg = chart.querySelector<SVGSVGElement>(".chart-placeholder svg");
    if (!chartSvg) {
      window.alert("This chart has no plotted data to export yet.");
      return;
    }
    setExportingPdf(name);
    let imageUrl: string | null = null;
    try {
      const { jsPDF } = await import("jspdf");
      const viewBox = chartSvg.viewBox.baseVal;
      const bounds = chartSvg.getBoundingClientRect();
      const svgWidth = viewBox.width || bounds.width;
      const svgHeight = viewBox.height || bounds.height;
      const svgClone = chartSvg.cloneNode(true) as SVGSVGElement;
      svgClone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      svgClone.setAttribute("width", String(svgWidth));
      svgClone.setAttribute("height", String(svgHeight));
      svgClone.style.fontFamily = "Arial, sans-serif";
      const svgBlob = new Blob([new XMLSerializer().serializeToString(svgClone)], { type: "image/svg+xml;charset=utf-8" });
      const chartImageUrl = URL.createObjectURL(svgBlob);
      imageUrl = chartImageUrl;
      const chartImage = new Image();
      await new Promise<void>((resolve, reject) => {
        chartImage.onload = () => resolve();
        chartImage.onerror = () => reject(new Error("Could not render the chart SVG."));
        chartImage.src = chartImageUrl;
      });
      const pixelScale = 3;
      const headerHeight = 72;
      const canvas = document.createElement("canvas");
      canvas.width = (svgWidth + 32) * pixelScale;
      canvas.height = (svgHeight + headerHeight + 16) * pixelScale;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Could not create a canvas for the chart image.");
      context.fillStyle = "#0d1928";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = "#dce7f2";
      context.font = `bold ${18 * pixelScale}px Arial`;
      context.fillText(name, 16 * pixelScale, 28 * pixelScale);
      context.fillStyle = "#91a5bb";
      context.font = `${10 * pixelScale}px Arial`;
      context.fillText(source === "simulation" ? "Simulation model only — not experimental" : "Live hardware readings", 16 * pixelScale, 52 * pixelScale);
      context.drawImage(chartImage, 16 * pixelScale, headerHeight * pixelScale, svgWidth * pixelScale, svgHeight * pixelScale);
      const pdf = new jsPDF({ orientation: canvas.width >= canvas.height ? "landscape" : "portrait", unit: "mm", format: "a4" });
      const margin = 10;
      const scale = Math.min(
        (pdf.internal.pageSize.getWidth() - margin * 2) / canvas.width,
        (pdf.internal.pageSize.getHeight() - margin * 2) / canvas.height,
      );
      const width = canvas.width * scale;
      const height = canvas.height * scale;
      pdf.addImage(canvas.toDataURL("image/png"), "PNG", (pdf.internal.pageSize.getWidth() - width) / 2, (pdf.internal.pageSize.getHeight() - height) / 2, width, height);
      const pdfUrl = URL.createObjectURL(pdf.output("blob"));
      const downloadLink = document.createElement("a");
      downloadLink.href = pdfUrl;
      downloadLink.download = `${name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.pdf`;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => URL.revokeObjectURL(pdfUrl), 1000);
    } catch (error) {
      console.error("Could not export the chart as a PDF.", error);
      window.alert("Could not create the chart PDF. Please try again.");
    } finally {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      setExportingPdf(null);
    }
  }
  function chartContent(name: string) {
    const style = { background: "#101c2d", border: "1px solid #263953", borderRadius: 8 };
    if (name === "Sensor Calibration Curve") return pairs.length
      ? <ScatterChart><CartesianGrid stroke="#263953" /><XAxis type="number" dataKey="reference" name="Reference height" unit=" cm" stroke="#91a5bb" /><YAxis type="number" dataKey="sensor" name="Estimated height" unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Scatter data={pairs} fill="#20d5ec" /><Line data={pairs.slice().sort((a,b)=>a.reference-b.reference).map((point)=>({reference:point.reference,sensor:regression.slope*point.reference+regression.intercept}))} dataKey="sensor" stroke="#f4b942" dot={false} /></ScatterChart>
      : <LineChart data={theoreticalCurve}><CartesianGrid stroke="#263953" /><XAxis dataKey="percentage" unit="%" stroke="#91a5bb" /><YAxis dataKey="height" unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Line dataKey="height" name="Configured transfer function (cm)" stroke="#20d5ec" dot={false} /><Line dataKey="current" name="Current modeled reading (cm)" stroke="#f4b942" connectNulls={false} /></LineChart>;
    if (name === "Bland–Altman Agreement") return pairs.length > 1
      ? <ScatterChart><CartesianGrid stroke="#263953" /><XAxis type="number" dataKey="average" name="Pair mean" unit=" cm" stroke="#91a5bb" /><YAxis type="number" dataKey="difference" name="Difference" unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Scatter data={blandData} fill="#20d5ec" /><ReferenceLine y={meanDifference} stroke="#f4b942" label="Mean bias" /><ReferenceLine y={meanDifference + agreement} stroke="#f05b64" strokeDasharray="4 4" label="Upper 95% limit" /><ReferenceLine y={meanDifference - agreement} stroke="#f05b64" strokeDasharray="4 4" label="Lower 95% limit" /></ScatterChart>
      : null;
    if (name === "Repeatability by Setpoint") return pairs.length > 1
      ? <ScatterChart><CartesianGrid stroke="#263953" /><XAxis type="number" dataKey="reference" name="Setpoint height" unit=" cm" stroke="#91a5bb" /><YAxis type="number" dataKey="sensor" name="Estimated height" unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Scatter data={pairs} fill="#20d5ec" /></ScatterChart>
      : null;
    if (name === "Residual Error Analysis") return pairs.length
      ? <ScatterChart><CartesianGrid stroke="#263953" /><XAxis type="number" dataKey="reference" name="Reference height" unit=" cm" stroke="#91a5bb" /><YAxis type="number" dataKey="residual" name="Residual" unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><ReferenceLine y={0} stroke="#f4b942" strokeDasharray="4 4" /><Scatter data={residualData} fill="#20d5ec" /></ScatterChart>
      : null;
    if (name === "Measurement Error Distribution") return pairs.length
      ? <BarChart data={histogram}><CartesianGrid stroke="#263953" /><XAxis dataKey="band" stroke="#91a5bb" /><YAxis stroke="#91a5bb" /><Tooltip contentStyle={style} /><Bar dataKey="count" fill="#20d5ec" name="Absolute error count" /></BarChart>
      : null;
    if (name === "Raw vs Filtered Signal") return hasData
      ? <LineChart data={telemetry}><CartesianGrid stroke="#263953" /><XAxis dataKey="time" stroke="#91a5bb" /><YAxis unit=" cm" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Line dataKey="distance" name="Raw distance" stroke="#91a5bb" dot={false} /><Line dataKey="filtered" name="Moving average (5)" stroke="#20d5ec" dot={false} /><Line dataKey="median" name="Median (5)" stroke="#f4b942" dot={false} /><Line dataKey="ema" name="EMA (α=0.35)" stroke="#a78bfa" dot={false} /></LineChart>
      : null;
    if (name === "Water-Level Telemetry") return hasData
      ? <LineChart data={telemetry}><CartesianGrid stroke="#263953" /><XAxis dataKey="time" stroke="#91a5bb" /><YAxis unit="%" domain={[0, 100]} stroke="#91a5bb" /><Tooltip contentStyle={style} /><Line dataKey="percentage" name="Water level" stroke="#20d5ec" dot={false} /></LineChart>
      : null;
    if (name === "Communication Performance") return telemetry.length > 1
      ? <LineChart data={telemetry.map((point, index) => ({ ...point, interval: index ? (new Date(sessionRecords[index].timestamp).getTime() - new Date(sessionRecords[index - 1].timestamp).getTime()) / 1000 : 0 }))}><CartesianGrid stroke="#263953" /><XAxis dataKey="time" stroke="#91a5bb" /><YAxis unit=" s" stroke="#91a5bb" /><Tooltip contentStyle={style} /><Line dataKey="interval" name="Reading interval" stroke="#20d5ec" dot={false} /></LineChart>
      : null;
    return null;
  }
  const needsReference = (name: string) => ["Bland–Altman Agreement", "Repeatability by Setpoint", "Residual Error Analysis", "Measurement Error Distribution"].includes(name);
  return <div className="page-stack">
    <PageHeading eyebrow="PUBLICATION-GRADE ANALYSIS" title="Research & Experimental Evaluation" />
    <div className="research-live-head"><div><span className={`source-tag ${source}`}>{source === "simulation" ? "SIMULATION — NOT EXPERIMENTAL" : "LIVE HARDWARE"}</span><p>{records.filter((record) => record.dataSource === source).length} readings in this source stream</p></div></div>
    <div className="research-live-metrics">
      <MetricCard icon={<Droplets />} title="Current Water Height" value={`${current.waterHeightCm.toFixed(2)} cm`} detail="Central calibrated calculation" status={current.valid ? "Valid reading" : "Outside range"} progress={current.percentage} tone="cyan" />
      <MetricCard icon={<Gauge />} title="Current Water Volume" value={`${current.volumeMl.toFixed(1)} mL`} detail={`${current.remainingMl.toFixed(1)} mL remaining`} status={`of ${settings.usableVolumeMl.toFixed(0)} mL`} progress={current.percentage} tone="blue" />
      <MetricCard icon={<Radio />} title="Current Fill" value={`${current.percentage.toFixed(1)}%`} detail={`Sensor distance ${current.distanceCm.toFixed(2)} cm`} status={current.valid ? "Updates with level control" : "Invalid sensor measurement"} progress={current.percentage} tone="amber" />
    </div>
    <div className="research-grid">{chartNames.map(([name, axis, detail]) => {
      const chart = chartContent(name);
      const placeholder = !chart;
      const message = needsReference(name)
        ? source === "simulation"
          ? "Waiting for multiple simulated setpoint readings. Values are model-only, not experimental results."
          : "Add paired, measured reference heights in Calibration Laboratory to calculate this scientific result."
        : name === "Sensor Calibration Curve"
          ? "Showing configured geometry response and current reading only. This is not an experimental calibration fit."
          : "Collect readings by changing the fill level in Overview or by connecting Arduino.";
      return <article className="research-chart card" key={name} ref={(element) => { chartRefs.current[name] = element; }}>
        <div className="chart-placeholder">
          {placeholder ? <><div className="placeholder-grid" /><span>{message}</span></> : <ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer>}
        </div>
        <div className="research-chart-meta"><div><h3>{name}</h3><p>{axis}</p><small>{name === "Communication Performance" && source === "simulation" ? "Simulation sample intervals · not USB latency" : detail}{name === "Sensor Calibration Curve" && !pairs.length ? " · CONFIGURED, NOT MEASURED" : source === "simulation" && pairs.length ? " · SIMULATION MODEL ONLY" : ""}</small></div><div className="chart-export-actions"><button aria-label={`Download ${name} data as CSV`} title="Download chart data (CSV)" onClick={() => exportChart(name)}><Download size={15} /></button><button aria-label={`Download ${name} chart as PDF`} title="Download chart image (PDF)" onClick={() => exportChartPdf(name)} disabled={exportingPdf === name}><FileText size={15} /></button></div></div>
      </article>;
    })}</div>
    {pairs.length > 0 && <div className="metric-definitions card"><h3>{source === "simulation" ? "Simulation model metrics — not experimental evidence (cm)" : "Paired reference measurement results (cm)"}</h3><div><span>MAE</span><strong>{stats.mae.toFixed(3)}</strong></div><div><span>RMSE</span><strong>{stats.rmse.toFixed(3)}</strong></div><div><span>MBE</span><strong>{stats.mbe.toFixed(3)}</strong></div><div><span>R²</span><strong>{stats.rSquared === null ? "Not defined" : stats.rSquared.toFixed(4)}</strong></div><p>{source === "simulation" ? "These values compare generated sensor samples to their selected simulation setpoints; do not cite them as measured device performance." : "Calculated only from recorded sensor/reference pairs. R² alone does not establish accuracy."}</p></div>}
  </div>;
}

function CalibrationPage({ settings, onSave }: { settings: GlassSettings; onSave: (settings: GlassSettings) => void }) {
  const [points, setPoints] = useState<{ reference: string; sensor: string }[]>([
    { reference: "0", sensor: "15" },
    { reference: "", sensor: "" },
  ]);
  const [experimentId, setExperimentId] = useState("EXP-001");
  const [trialId, setTrialId] = useState("TRIAL-001");
  function addPoint() { setPoints((current) => [...current, { reference: "", sensor: "" }]); }
  function updatePoint(index: number, key: "reference" | "sensor", value: string) {
    setPoints((current) => current.map((point, i) => i === index ? { ...point, [key]: value } : point));
  }
  const validPairs = points.map((point) => ({ reference: Number(point.reference), sensor: Number(point.sensor) })).filter((point) => point.reference >= 0 && point.sensor > 0);
  function saveCalibration() {
    const stored = JSON.parse(localStorage.getItem("smart-aqua-calibrations") || "[]");
    stored.push({ id: `CAL-${Date.now()}`, experimentId, trialId, points: validPairs, savedAt: new Date().toISOString() });
    localStorage.setItem("smart-aqua-calibrations", JSON.stringify(stored));
  }
  return <div className="page-stack"><PageHeading eyebrow="CALIBRATION WORKFLOW" title="Calibration Laboratory" /><div className="calibration-grid"><div className="card calibration-card"><div className="calibration-steps">{["Empty the glass","Record empty distance","Add measured water","Record reference height","Capture sensor reading","Repeat setpoints","Evaluate and save"].map((step, index) => <div key={step}><span>{index + 1}</span><strong>{step}</strong></div>)}</div></div><div className="card point-card"><div className="card-heading"><div><span className="eyebrow">MULTI-POINT CALIBRATION</span><h2>Reference Measurements</h2></div><span className="sample-label">NO DATA FABRICATED</span></div><div className="experiment-fields"><label>Experiment ID<input value={experimentId} onChange={(event) => setExperimentId(event.target.value)} /></label><label>Trial ID<input value={trialId} onChange={(event) => setTrialId(event.target.value)} /></label></div><div className="point-table"><div><strong>Reference height (cm)</strong><strong>Sensor distance (cm)</strong></div>{points.map((point, index) => <div key={index}><input type="number" value={point.reference} onChange={(event) => updatePoint(index, "reference", event.target.value)} /><input type="number" value={point.sensor} onChange={(event) => updatePoint(index, "sensor", event.target.value)} /></div>)}</div><div className="device-actions"><button className="secondary-button" onClick={addPoint}>Add point</button><button className="primary-button" onClick={saveCalibration}><ShieldCheck size={16} />Save calibration version</button></div></div></div><div className="calibration-note card"><AlertTriangle size={18} /><div><strong>Provisional configuration</strong><p>Empty distance, full distance and usable volume must be verified experimentally. Existing records retain the calibration version under which they were collected.</p></div></div></div>;
}

function SignalPage({ records, source }: { records: MeasurementRecord[]; source: "hardware" | "simulation" }) {
  const [windowSize, setWindowSize] = useState(5);
  const [method, setMethod] = useState("Moving average");
  const sourceRecords = records.filter((record) => record.dataSource === source).slice(-60);
  const rawValues = sourceRecords.map((record) => record.rawDistanceCm);
  const moving = movingAverage(rawValues, windowSize);
  const median = medianFilter(rawValues, windowSize);
  const exponential = exponentialMovingAverage(rawValues, 0.35);
  const filteredValues = method === "Median filter" ? median : method === "Exponential moving average" ? exponential : method === "Raw measurement" ? rawValues : moving;
  const raw = sourceRecords.map((record, index) => ({
    time: new Date(record.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    raw: rawValues[index],
    filtered: filteredValues[index],
  }));
  return <div className="page-stack"><PageHeading eyebrow={`DIGITAL SIGNAL PROCESSING · ${source.toUpperCase()}`} title="Signal Processing" /><div className="signal-controls card"><label>Filter method<select value={method} onChange={(event) => setMethod(event.target.value)}><option>Raw measurement</option><option>Moving average</option><option>Median filter</option><option>Exponential moving average</option></select></label><label>Window / alpha<div><input type="number" min="2" max="50" value={windowSize} onChange={(event) => setWindowSize(clamp(Number(event.target.value), 2, 50))} /><b>samples</b></div></label></div><div className="chart-card card"><div className="card-heading"><div><span className="eyebrow">RAW VS FILTERED SIGNAL</span><h2>{method}</h2></div></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={raw}><CartesianGrid stroke="#213249" strokeDasharray="4 4" vertical={false} /><XAxis dataKey="time" stroke="#7f95ab" /><YAxis unit=" cm" stroke="#7f95ab" /><Tooltip contentStyle={{ background: "#101c2d", border: "1px solid #263953" }} /><Line type="monotone" dataKey="raw" stroke="#91a5bb" strokeWidth={1} dot={false} name="Raw" /><Line type="monotone" dataKey="filtered" stroke="#20d5ec" strokeWidth={2} dot={false} name={method} /></LineChart></ResponsiveContainer></div></div><div className="info-strip card"><AlertTriangle size={19} /><div><strong>No filter has been designated the best performer.</strong><p>Method comparison requires reference measurements, noise statistics and response-delay experiments.</p></div></div></div>;
}

function AlertsPage({ serialError, connection, distanceValid }: { serialError: string; connection: string; distanceValid: boolean }) {
  const alerts = [
    { type: "Sensor validation", severity: "High", description: distanceValid ? "Current distance is within the calibrated physical range." : "Incoming reading is outside the physical range.", active: !distanceValid },
    { type: "Arduino communication", severity: "Critical", description: serialError || (connection === "connected" ? "Serial communication established." : "Hardware is disconnected."), active: connection !== "connected" },
  ];
  return <div className="page-stack"><PageHeading eyebrow="EVENT MONITOR" title="Alerts & Notifications" /><div className="alert-list">{alerts.map((alert) => <article className="alert-card card" key={alert.type}><div className={`severity-icon ${alert.severity.toLowerCase()}`}><AlertTriangle size={18} /></div><div><h3>{alert.type}</h3><p>{alert.description}</p><small>{new Date().toLocaleString()}</small></div><span className={alert.active ? "active-alert" : "acknowledged"}>{alert.active ? "Active" : "Acknowledged"}</span></article>)}</div></div>;
}

function DevicePage({ connection, settings, preview, error, onConnect, onDisconnect }: { connection: string; settings: GlassSettings; preview: string; error: string; onConnect: () => void; onDisconnect: () => void }) {
  return <div className="page-stack"><PageHeading eyebrow="HARDWARE CONFIGURATION" title="Device Management" /><div className="device-grid"><div className="card device-card"><div className="card-heading"><div><span className="eyebrow">CONNECTION</span><h2>Arduino UNO</h2></div><span className={`device-status ${connection}`}><i />{connection}</span></div><div className="device-form"><label>Serial port<select><option>Browser-selected USB serial port</option></select></label><label>Baud rate<select defaultValue={settings.baudRate}><option value="9600">9600</option><option value="115200">115200</option></select></label></div><div className="device-actions"><button className="primary-button" onClick={onConnect}><Usb size={16} />Connect</button><button className="secondary-button" onClick={onDisconnect}>Disconnect</button></div>{error && <div className="error-banner"><AlertTriangle size={16} />{error}</div>}<div className="serial-preview"><span>Incoming serial data</span><code>{preview}</code></div></div><div className="card architecture-card"><PageHeading eyebrow="TECHNICAL ARCHITECTURE" title="Hardware Data Flow" /><div className="architecture"><Node icon={<Radio />} label="HC-SR04" sub="Ultrasonic distance" /><ArchitectureLine /><Node icon={<Cpu />} label="Arduino UNO" sub="Processes reading" /><ArchitectureLine /><Node icon={<Database />} label="16×2 LCD" sub="Local display" /><ArchitectureLine /><Node icon={<Usb />} label="USB Serial" sub="JSON protocol" /><ArchitectureLine /><Node icon={<LayoutDashboard />} label="Web Dashboard" sub="Calculates results" /></div><p className="proposed-note"><AlertTriangle size={14} />Pin configuration must match the actual prototype. The firmware remains responsible for the LCD and independent USB operation.</p></div></div></div>;
}

function Node({ icon, label, sub }: { icon: React.ReactNode; label: string; sub: string }) { return <div className="architecture-node"><div>{icon}</div><strong>{label}</strong><span>{sub}</span></div>; }
function ArchitectureLine() { return <div className="architecture-line"><span /></div>; }

function SettingsPage({ settings, onSave }: { settings: GlassSettings; onSave: (settings: GlassSettings) => void }) {
  const [draft, setDraft] = useState(settings);
  useEffect(() => setDraft(settings), [settings]);
  const update = (key: keyof GlassSettings, value: string) => setDraft((current) => ({ ...current, [key]: Number(value) }));
  function reset() {
    setDraft(DEFAULT_GLASS_SETTINGS);
    onSave(DEFAULT_GLASS_SETTINGS);
  }
  return <div className="page-stack"><PageHeading eyebrow="PERSISTENT CONFIGURATION" title="System Configuration" /><div className="settings-grid"><div className="card settings-card"><h3>Glass Geometry</h3>{[["internalHeightCm", "Internal height", "cm"], ["internalDiameterCm", "Internal diameter", "cm"], ["emptyDistanceCm", "Empty distance", "cm"], ["fullDistanceCm", "Full distance", "cm"], ["sensorOffsetCm", "Sensor offset", "cm"], ["usableVolumeMl", "Usable capacity", "mL"]].map(([key, label, unit]) => <label key={key}><span>{label}</span><div><input type="number" value={draft[key as keyof GlassSettings]} onChange={(event) => update(key as keyof GlassSettings, event.target.value)} /><b>{unit}</b></div></label>)}</div><div className="card settings-card"><h3>Status Thresholds</h3>{[["lowThreshold", "Low-water threshold", "%"], ["highThreshold", "High-water threshold", "%"], ["fullThreshold", "Near-full threshold", "%"]].map(([key, label, unit]) => <label key={key}><span>{label}</span><div><input type="number" value={draft[key as keyof GlassSettings]} onChange={(event) => update(key as keyof GlassSettings, event.target.value)} /><b>{unit}</b></div></label>)}</div><div className="card settings-card"><h3>Communication</h3><label><span>Baud rate</span><select value={draft.baudRate} onChange={(event) => update("baudRate", event.target.value)}><option value="9600">9600</option><option value="115200">115200</option></select></label><label><span>Sampling interval</span><div><input type="number" value={draft.samplingIntervalMs} onChange={(event) => update("samplingIntervalMs", event.target.value)} /><b>ms</b></div></label><div className="settings-note"><AlertTriangle size={16} /><p>Calibration values are provisional until verified by measurements.</p></div></div></div><div className="settings-actions"><button className="secondary-button" onClick={reset}><RefreshCw size={16} />Reset to defaults</button><button className="primary-button" onClick={() => onSave(draft)}><ShieldCheck size={16} />Save configuration</button></div></div>;
}

function AboutPage() {
  return <div className="page-stack"><div className="about-card card"><div className="about-hero"><div className="brand-mark large"><Droplets size={28} /></div><div><span className="eyebrow">PROJECT INFORMATION</span><h2>SMART AQUA MONITOR — RESEARCH EDITION</h2></div></div><p>An Arduino UNO ultrasonic water-level monitoring and experimental analytics platform for a small transparent glass vessel. The system uses HC-SR04 distance measurements, local LCD output and USB serial communication for real-time digital-twin visualization and scientific evaluation.</p><div className="hardware-list"><div><Cpu size={20} /><span><strong>Arduino UNO</strong>Measurement controller</span></div><div><Radio size={20} /><span><strong>HC-SR04</strong>Ultrasonic sensor</span></div><div><Database size={20} /><span><strong>16×2 LCD</strong>Standalone display</span></div><div><Droplets size={20} /><span><strong>Glass Vessel</strong>Experimental container</span></div></div><div className="method-card"><h3>Measurement method</h3><p><b>Water height</b> = Empty distance − current sensor distance − mounting offset.</p><p><b>Percentage</b> = (Empty distance − current distance) / (Empty distance − full distance) × 100.</p><p><b>Cylindrical volume</b> = π × radius² × water height. A usable-volume calibration may be applied to non-perfect containers.</p></div></div></div>;
}
