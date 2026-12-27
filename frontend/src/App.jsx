import React, { useEffect, useRef, useState } from "react";
import {
  Activity, AudioLines, Bot, BrainCircuit, CalendarDays, Check, ChevronDown,
  CircleHelp, Clock3, Command, Cpu, FileText, Github, Globe2, Headphones,
  History, LayoutDashboard, Mail, Menu, Mic, MicOff, MoreHorizontal,
  Paperclip, Pause, Play, Plus, Radio, Send, Settings2, ShieldCheck,
  Sparkles, Terminal, Workflow, X, Zap
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8010";

const starterPrompts = [
  { icon: Mail, label: "Email briefing", prompt: "Prepare a briefing of my important emails." },
  { icon: Globe2, label: "Research a topic", prompt: "Research the latest developments in AI agents and summarize the key findings." },
  { icon: CalendarDays, label: "Plan my day", prompt: "Help me plan my day and identify my top priorities." },
  { icon: FileText, label: "Create a report", prompt: "Create a concise project status report from the information I provide." }
];

function Orb({ state = "idle", compact = false }) {
  return (
    <div className={`orb-wrap ${compact ? "orb-compact" : ""} orb-${state}`}>
      <div className="orb-halo halo-one" />
      <div className="orb-halo halo-two" />
      <div className="orb-ring ring-a" />
      <div className="orb-ring ring-b" />
      <div className="orb-ring ring-c" />
      <div className="orb-core">
        <div className="orb-glint" />
        <div className="orb-inner-grid" />
        <AudioLines size={compact ? 21 : 30} strokeWidth={1.25} />
      </div>
      {!compact && <div className="orb-sparks"><i /><i /><i /><i /><i /><i /></div>}
    </div>
  );
}

function StatusPill({ children, tone = "cyan" }) {
  return <span className={`status-pill ${tone}`}><i />{children}</span>;
}

function App() {
  const [activeNav, setActiveNav] = useState("Command Center");
  const [command, setCommand] = useState("");
  const [messages, setMessages] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("jarvis-messages") || "null");
      if (Array.isArray(saved) && saved.length) return saved;
    } catch { /* Ignore invalid local history. */ }
    return [{ role: "assistant", text: "Good morning. I'm online and ready. Give me a task, and I'll plan the safest way to get it done.", time: "NOW" }];
  });
  const [voiceOutputOn, setVoiceOutputOn] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceChoices, setVoiceChoices] = useState([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const [orbState, setOrbState] = useState("idle");
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [micSupported, setMicSupported] = useState(true);
  const [backendStatus, setBackendStatus] = useState("checking");
  const [zapierStatus, setZapierStatus] = useState("checking");
  const [healthInfo, setHealthInfo] = useState(null);
  const [systemLogs, setSystemLogs] = useState(() => { try { return JSON.parse(localStorage.getItem("jarvis-system-logs") || "[]"); } catch { return []; } });
  const [taskLog, setTaskLog] = useState([
    { title: "JARVIS initialized", detail: "Local interface ready", time: "Just now", status: "complete" },
    { title: "Automation bridge", detail: "Waiting for Zapier webhook configuration", time: "Setup", status: "pending" },
    { title: "Computer control", detail: "Safe Windows folder and app commands enabled", time: "Local", status: "complete" }
  ]);
  const [showSettings, setShowSettings] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const inputRef = useRef(null);
  const bottomRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    let cancelled = false;

    async function checkBackend() {
      try {
        const response = await fetch(`${API_BASE}/api/health`);
        if (!response.ok) throw new Error("Backend health check failed");
        const health = await response.json();
        if (!cancelled) {
          setBackendStatus("online");
          setHealthInfo(health);
          setZapierStatus(health.zapier_configured || health.zapier_trigger_configured ? "connected" : "not configured");
        }
      } catch {
        if (!cancelled) { setBackendStatus("offline"); setZapierStatus("unknown"); }
      }
    }

    checkBackend();

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) setMicSupported(false);
    if ("speechSynthesis" in window) {
      const loadVoices = () => {
        const voices = window.speechSynthesis.getVoices().filter(v => /^en(-|_)/i.test(v.lang));
        setVoiceChoices(voices);
        setSelectedVoiceURI(current => current || voices.find(v => /natural|neural|aria|jenny|samantha|google us english/i.test(v.name))?.voiceURI || voices[0]?.voiceURI || "");
      };
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }

    return () => {
      cancelled = true;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Recognition may already be stopped; nothing else is required.
        }
      }
    };
  }, []);

  useEffect(() => {
    try { localStorage.setItem("jarvis-messages", JSON.stringify(messages.slice(-60))); } catch { /* Storage may be unavailable. */ }
    if (bottomRef.current && typeof bottomRef.current.scrollIntoView === "function") {
      bottomRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages]);

  const addLog = (entry) => {
    const stamped = { ...entry, id: `${Date.now()}-${Math.random()}` };
    setTaskLog(prev => [stamped, ...prev].slice(0, 100));
    setSystemLogs(prev => [{ ...stamped, source: "JARVIS UI" }, ...prev].slice(0, 200));
  };

  useEffect(() => {
    try { localStorage.setItem("jarvis-task-history", JSON.stringify(taskLog)); } catch {}
  }, [taskLog]);
  useEffect(() => {
    try { localStorage.setItem("jarvis-system-logs", JSON.stringify(systemLogs)); } catch {}
  }, [systemLogs]);

  async function sendCommand(value = command) {
    const clean = value.trim();
    if (!clean || busy) return;
    const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setMessages(prev => [...prev, { role: "user", text: clean, time: now }]);
    setCommand("");
    setBusy(true);
    setOrbState("thinking");
    addLog({ title: "New command received", detail: clean.length > 54 ? clean.slice(0, 54) + "…" : clean, time: "Now", status: "active" });

    try {
      const response = await fetch(`${API_BASE}/api/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command: clean, session_id: "jarvis-web-session" })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "The command could not be processed.");
      if (data.mode === "zapier_pending" && data.request_id) {
        const pendingTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        setMessages(prev => [...prev, { role: "assistant", text: "Working on it...", time: pendingTime, meta: "ZAPIER WORKFLOW · PROCESSING", requestId: data.request_id }]);
        addLog({ title: "Zapier is processing command", detail: "Waiting for the secure callback response", time: "Now", status: "active" });

        let completed = false;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          await new Promise(resolve => window.setTimeout(resolve, 2000));
          const resultResponse = await fetch(\`${API_BASE}/api/command-result/${data.request_id}\`);
          if (!resultResponse.ok) continue;
          const result = await resultResponse.json();
          if (result.status === "completed") {
            data.reply = result.reply || "Zapier completed the task.";
            data.intent = result.intent || "";
            data.plan = result.plan || "";
            data.mode = ["yes", "true", "required"].includes(String(result.approval_required || "no").toLowerCase()) ? "guarded" : "zapier_ai";
            completed = true;
            break;
          }
          if (result.status === "not_found") break;
        }
        if (!completed) {
          const timeoutText = "Zapier is taking longer than expected. Try again.";
          setMessages(prev => prev.map(message => message.requestId === data.request_id
            ? { ...message, text: timeoutText, meta: "ZAPIER RESPONSE DELAYED" }
            : message));
          addLog({ title: "Zapier response delayed", detail: "No completed callback received within 120 seconds", time: "Now", status: "pending" });
          setOrbState("idle");
          return;
        }
        const completedText = [data.reply, data.plan ? \`Plan: ${data.plan}\` : "", data.intent ? \`Intent: ${data.intent}\` : ""].filter(Boolean).join("\n\n");
        setMessages(prev => prev.map(message => message.requestId === data.request_id
          ? { ...message, text: completedText, meta: data.mode === "guarded" ? "APPROVAL REQUIRED" : "ZAPIER AI RESPONSE" }
          : message));
      }
      const replyText = data.reply || "I received your command. The task router is ready for the next integration step.";
      if (data.mode !== "zapier_ai" && data.mode !== "guarded") {
        setMessages(prev => [...prev, {
          role: "assistant",
          text: replyText,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          meta: data.mode === "local_action" ? "LOCAL WINDOWS ACTION COMPLETED" : data.mode === "zapier_queued" ? "ZAPIER WORKFLOW ACCEPTED · RESULT IN ZAPIER" : data.mode === "demo" ? "DEMO MODE" : "JARVIS RESPONSE"
        }]);
      }
      addLog({ title: data.mode === "local_action" ? "Local computer action completed" : data.mode === "zapier_ai" ? "Zapier AI responded" : data.mode === "zapier_queued" ? "Zapier workflow accepted command" : "Command processed", detail: data.mode === "local_action" ? "A safe allowlisted Windows action was launched" : data.mode === "zapier_queued" ? "Open Zapier run history for the completed result" : data.zapier_notified ? "Command delivered to the Zapier workflow" : "Backend returned a response", time: "Now", status: "complete" });
      if (voiceOutputOn && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(replyText);
        const selectedVoice = window.speechSynthesis.getVoices().find(v => v.voiceURI === selectedVoiceURI);
        if (selectedVoice) utterance.voice = selectedVoice;
        utterance.lang = selectedVoice?.lang || "en-US";
        utterance.rate = 0.92;
        utterance.pitch = 1.0;
        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utterance);
      }
      setOrbState("speaking");
      window.setTimeout(() => setOrbState("idle"), 1800);
    } catch (error) {
      setMessages(prev => [...prev, { role: "assistant", text: `I couldn't reach the JARVIS backend. ${error.message} Start the backend and try again.`, time: "NOW", meta: "CONNECTION NOTICE" }]);
      addLog({ title: "Backend unavailable", detail: "Check that the API server is running on localhost:8010", time: "Now", status: "pending" });
      setOrbState("idle");
    } finally {
      setBusy(false);
    }
  }

  function toggleVoice() {
    if (!micSupported) return;
    if (voiceOn) {
      recognitionRef.current?.stop();
      setVoiceOn(false);
      return;
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.onstart = () => { setVoiceOn(true); setOrbState("listening"); };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map(r => r[0].transcript).join("");
      setCommand(transcript);
    };
    recognition.onerror = () => { setVoiceOn(false); setOrbState("idle"); };
    recognition.onend = () => { setVoiceOn(false); setOrbState("idle"); };
    recognitionRef.current = recognition;
    recognition.start();
  }

  const navItems = [
    { label: "Command Center", icon: LayoutDashboard },
    { label: "Task History", icon: History },
    { label: "Automations", icon: Workflow },
    { label: "System Logs", icon: Terminal }
  ];

  return (
    <div className="app-shell">
      <div className="ambient ambient-a" /><div className="ambient ambient-b" />
      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><div className="brand-mark-inner"><AudioLines size={19} /></div></div>
          <div><div className="brand-name">J.A.R.V.I.S<span>®</span></div><div className="brand-sub">PERSONAL INTELLIGENCE</div></div>
          <button className="icon-button sidebar-close" onClick={() => setSidebarOpen(false)}><X size={17}/></button>
        </div>
        <div className="workspace-switch">
          <div className="workspace-avatar">A</div>
          <div className="workspace-copy"><b>Abdullah's Workspace</b><span>Personal environment</span></div>
          <ChevronDown size={15} />
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav">
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setSidebarOpen(false); }}>
              <Icon size={17} strokeWidth={1.7}/><span>{label}</span>{label === "Automations" && <span className="nav-count">03</span>}
            </button>
          ))}
        </nav>
        <div className="nav-label integrations-label">CONNECTED SYSTEMS</div>
        <div className="integration-list">
          <div className="integration-item"><span className="integration-icon zapier"><Zap size={15}/></span><span>Zapier</span><i className="connection-dot pending-dot"/></div>
          <div className="integration-item"><span className="integration-icon gmail"><Mail size={15}/></span><span>Gmail</span><i className="connection-dot"/></div>
          <div className="integration-item"><span className="integration-icon drive"><FileText size={15}/></span><span>Google Drive</span><i className="connection-dot"/></div>
          <div className="integration-item"><span className="integration-icon browser"><Globe2 size={15}/></span><span>Browser Agent</span><i className="connection-dot pending-dot"/></div>
        </div>
        <div className="sidebar-bottom">
          <div className="system-card">
            <div className="system-card-head"><span>CORE SYSTEMS</span><StatusPill tone={backendStatus === "online" ? "green" : "amber"}>{backendStatus === "online" ? "API ONLINE" : backendStatus === "offline" ? "API OFFLINE" : "CHECKING"}</StatusPill></div>
            <div className="system-meter"><span style={{ width: backendStatus === "online" ? "86%" : "28%" }}/></div>
            <div className="system-card-foot"><span>Agent readiness</span><b>{backendStatus === "online" ? "86%" : "28%"}</b></div>
          </div>
          <button className="profile-row" onClick={() => setShowSettings(true)}>
            <div className="profile-avatar">AM</div><div className="profile-copy"><b>Abdullah</b><span>Administrator</span></div><Settings2 size={16}/>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu" onClick={() => setSidebarOpen(true)}><Menu size={19}/></button>
            <div className="breadcrumb">Workspace <span>/</span> <b>{activeNav}</b></div>
          </div>
          <div className="topbar-right">
            <div className="secure-label"><ShieldCheck size={14}/> PRIVATE SESSION</div>
            <div className="top-divider"/>
            <button className="icon-button" title="Help"><CircleHelp size={17}/></button>
            <button className="icon-button" title="Settings" onClick={() => setShowSettings(true)}><Settings2 size={17}/></button>
            <div className="top-avatar">AM</div>
          </div>
        </header>

        {activeNav === "Command Center" ? (
          <div className="dashboard">
            <section className="welcome-row">
              <div>
                <div className="eyebrow"><span className="eyebrow-line"/> YOUR INTELLIGENCE, AMPLIFIED</div>
                <h1>Good morning, <em>Abdullah.</em></h1>
                <p>Your command center is ready. What shall we accomplish today?</p>
              </div>
              <div className="date-chip"><Clock3 size={15}/>{new Date().toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</div>
            </section>

            <section className="hero-grid">
              <div className="orb-panel panel">
                <div className="panel-topline"><span>NEURAL CORE <i className="live-dot"/></span><span className="mono">J.A.R.V.I.S / CORE-01</span></div>
                <div className="orb-stage">
                  <div className="orb-coordinate coord-left">NEURAL NETWORK<br/><b>ACTIVE</b></div>
                  <Orb state={orbState}/>
                  <div className="orb-coordinate coord-right">PROCESSING<br/><b>{orbState.toUpperCase()}</b></div>
                  <div className="orb-caption"><span className="caption-line"/><span>{orbState === "idle" ? "AWAITING INSTRUCTION" : orbState === "listening" ? "LISTENING TO YOUR VOICE" : orbState === "thinking" ? "ANALYZING YOUR REQUEST" : "GENERATING RESPONSE"}</span><span className="caption-line"/></div>
                </div>
                <div className="orb-stats">
                  <div><span>CORE STATUS</span><b><i className="live-dot"/> OPERATIONAL</b></div>
                  <div><span>INTERFACE</span><b>WEB / DESKTOP</b></div>
                  <div><span>SECURITY</span><b><ShieldCheck size={12}/> GUARDED</b></div>
                </div>
              </div>

              <div className="right-stack">
                <div className="quick-stats">
                  <div className="stat-card panel"><div className="stat-icon cyan"><Activity size={17}/></div><span>Tasks today</span><strong>01</strong><small>Session activity</small></div>
                  <div className="stat-card panel"><div className="stat-icon violet"><Workflow size={17}/></div><span>Automations</span><strong>03</strong><small>Ready to connect</small></div>
                </div>
                <div className="capability-panel panel">
                  <div className="panel-heading"><div><span className="section-kicker">CAPABILITY MATRIX</span><h3>Systems overview</h3></div><button className="more-button"><MoreHorizontal size={18}/></button></div>
                  {[
                    { icon: BrainCircuit, name: "AI Reasoning", detail: "Command interpretation", state: "Foundation ready", tone: "good" },
                    { icon: Zap, name: "Zapier Engine", detail: "App automation bridge", state: "Awaiting setup", tone: "wait" },
                    { icon: Globe2, name: "Browser Control", detail: "Web navigation & actions", state: "Planned", tone: "muted" },
                    { icon: Headphones, name: "Voice Interface", detail: "Speech recognition", state: micSupported ? "Browser supported" : "Not supported", tone: micSupported ? "good" : "muted" }
                  ].map(({ icon: Icon, name, detail, state, tone }) => <div className="capability-row" key={name}><div className="cap-icon"><Icon size={16}/></div><div className="cap-copy"><b>{name}</b><span>{detail}</span></div><span className={`cap-state ${tone}`}>{state}</span></div>)}
                </div>
              </div>
            </section>

            <section className="shortcut-panel panel">
              <div className="panel-heading"><div><span className="section-kicker">PERSONAL WORKSPACE</span><h3>Quick launch</h3></div><span className="shortcut-note">ONE-CLICK LOCAL ACTIONS</span></div>
              <div className="shortcut-grid">
                {[{label:"Microsoft Edge",cmd:"open browser",symbol:"E"},{label:"Notepad",cmd:"open notepad",symbol:"N"},{label:"Calculator",cmd:"open calculator",symbol:"＋"},{label:"Downloads",cmd:"open downloads",symbol:"↓"},{label:"Desktop",cmd:"open my desktop",symbol:"⌂"}].map(item => <button className="shortcut-tile" key={item.label} onClick={() => sendCommand(item.cmd)}><span>{item.symbol}</span><b>{item.label}</b><small>LAUNCH</small></button>)}
              </div>
            </section>

            <section className="command-section">
              <div className="section-heading"><div><span className="section-kicker">COMMAND INTERFACE</span><h2>How can I assist you?</h2></div><span className="command-hint"><Command size={13}/> Natural language enabled</span></div>
              <div className={`command-box panel ${busy ? "command-busy" : ""}`}>
                <div className="command-input-row">
                  <div className="command-prefix"><Sparkles size={17}/></div>
                  <textarea ref={inputRef} rows={1} value={command} onChange={e => setCommand(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendCommand(); } }} placeholder="Tell JARVIS what you need done..." />
                  {isSpeaking && <button className="stop-speaking-button" onClick={() => { window.speechSynthesis?.cancel(); setIsSpeaking(false); setOrbState("idle"); }} title="Stop JARVIS voice"><Pause size={16}/> STOP</button>}
                  <button className={`voice-button ${voiceOn ? "voice-active" : ""}`} onClick={toggleVoice} title={micSupported ? "Use voice input" : "Voice input not supported"} disabled={!micSupported}>{voiceOn ? <MicOff size={18}/> : <Mic size={18}/>}</button>
                  <button className="send-button" onClick={() => sendCommand()} disabled={!command.trim() || busy}>{busy ? <span className="button-spinner"/> : <Send size={17}/>}</button>
                </div>
                <div className="command-footer"><span><ShieldCheck size={12}/> Actions requiring approval will pause for your confirmation.</span><span>ENTER TO SEND <kbd>↵</kbd></span></div>
              </div>
              <div className="prompt-row">
                {starterPrompts.map(({ icon: Icon, label, prompt }) => <button className="prompt-chip" key={label} onClick={() => { setCommand(prompt); inputRef.current?.focus(); }}><Icon size={14}/>{label}<Plus size={12}/></button>)}
              </div>
            </section>

            <section className="bottom-grid">
              <div className="activity-panel panel">
                <div className="panel-heading"><div><span className="section-kicker">LIVE MONITOR</span><h3>Recent activity</h3></div><button className="text-button" onClick={() => setActiveNav("Task History")}>View history <span>↗</span></button></div>
                <div className="activity-list">
                  {taskLog.slice(0, 4).map((item, i) => <div className="activity-row" key={`${item.title}-${i}`}><div className={`activity-icon ${item.status}`}>{item.status === "complete" ? <Check size={14}/> : item.status === "active" ? <Activity size={14}/> : <Clock3 size={14}/>}</div><div className="activity-copy"><b>{item.title}</b><span>{item.detail}</span></div><time>{item.time}</time></div>)}
                </div>
              </div>
              <div className="response-panel panel">
                <div className="panel-heading"><div><span className="section-kicker">CONVERSATION</span><h3>JARVIS feed</h3></div><StatusPill tone="green">LIVE</StatusPill></div>
                <div className="message-feed">
                  {messages.slice(-3).map((m, i) => <div className={`feed-message ${m.role}`} key={i}><div className="feed-avatar">{m.role === "assistant" ? <AudioLines size={14}/> : "A"}</div><div className="feed-content"><div className="feed-meta"><b>{m.role === "assistant" ? "JARVIS" : "YOU"}</b><time>{m.time}</time></div><p>{m.text}</p>{m.meta && <span className="message-meta">{m.meta}</span>}</div></div>)}
                  <div ref={bottomRef}/>
                </div>
              </div>
            </section>
            <footer className="footer"><span>J.A.R.V.I.S © 2026</span><span>BUILT FOR INTELLIGENT WORKFLOWS <i/> SECURE BY DESIGN</span><span>VERSION 0.1.0</span></footer>
          </div>
        ) : (
          <div className="dashboard module-dashboard">
            <section className="welcome-row"><div><div className="eyebrow"><span className="eyebrow-line"/> J.A.R.V.I.S WORKSPACE</div><h1>{activeNav}</h1><p>{activeNav === "Task History" ? "A persistent record of commands processed in this browser." : activeNav === "Automations" ? "Live configuration status for the automation and integration bridge." : "Recent runtime events captured by this dashboard."}</p></div><button className="primary-action" onClick={() => setActiveNav("Command Center")}>Command Center →</button></section>
            {activeNav === "Task History" && <section className="activity-panel panel module-panel"><div className="panel-heading"><div><span className="section-kicker">RECENT COMMANDS</span><h3>Task activity</h3></div><button className="text-button" onClick={() => { setTaskLog([]); localStorage.removeItem("jarvis-task-history"); }}>Clear history</button></div>{taskLog.length ? <div className="activity-list">{taskLog.map((item,i)=><div className="activity-row" key={item.id || `${item.title}-${i}`}><div className={`activity-icon ${item.status}`}><Check size={14}/></div><div className="activity-copy"><b>{item.title}</b><span>{item.detail}</span></div><time>{item.time}</time></div>)}</div> : <p className="module-empty">No tasks recorded yet. Send a command from Command Center.</p>}</section>}
            {activeNav === "Automations" && <><section className="quick-stats module-stats"><div className="stat-card panel"><div className="stat-icon cyan"><Zap size={17}/></div><span>Zapier bridge</span><strong>{zapierStatus === "connected" ? "READY" : "CHECK"}</strong><small>Webhook configured</small></div><div className="stat-card panel"><div className="stat-icon violet"><Radio size={17}/></div><span>Callback receiver</span><strong>{healthInfo?.callback_configured ? "ON" : "OFF"}</strong><small>{healthInfo?.callback_configured ? "Public callback configured" : "Requires public HTTPS tunnel + token"}</small></div><div className="stat-card panel"><div className="stat-icon cyan"><BrainCircuit size={17}/></div><span>Direct LLM</span><strong>{healthInfo?.llm_configured ? "ON" : "OFF"}</strong><small>Optional local AI provider</small></div></section><section className="capability-panel panel module-panel"><div className="panel-heading"><div><span className="section-kicker">CONNECTED SYSTEMS</span><h3>Integration readiness</h3></div></div>{[{name:"JARVIS API",detail:"Local FastAPI backend",ok:backendStatus==="online"},{name:"Zapier workflow",detail:"Webhook trigger configured; final callback depends on public URL",ok:zapierStatus==="connected"},{name:"Gmail",detail:"Available only through an authenticated Zapier Gmail action",ok:false},{name:"Google Drive",detail:"Requires an authenticated Drive action in Zapier",ok:false},{name:"Browser Agent",detail:"Local browser automation agent is not installed in this build",ok:false}].map(x=><div className="capability-row" key={x.name}><div className="cap-icon"><Workflow size={16}/></div><div className="cap-copy"><b>{x.name}</b><span>{x.detail}</span></div><span className={`cap-state ${x.ok?"good":"wait"}`}>{x.ok?"Configured":"Not configured"}</span></div>)}</section></>}
            {activeNav === "System Logs" && <section className="activity-panel panel module-panel"><div className="panel-heading"><div><span className="section-kicker">RUNTIME EVENTS</span><h3>System log</h3></div><button className="text-button" onClick={() => { setSystemLogs([]); localStorage.removeItem("jarvis-system-logs"); }}>Clear logs</button></div>{systemLogs.length ? <div className="activity-list">{systemLogs.map((item,i)=><div className="activity-row" key={item.id || i}><div className={`activity-icon ${item.status}`}><Terminal size={14}/></div><div className="activity-copy"><b>{item.title}</b><span>{item.detail}</span></div><time>{item.time}</time></div>)}</div> : <p className="module-empty">No runtime events recorded yet. Backend health and command events will appear here.</p>}</section>}
          </div>
        )}
      </main>

      {showSettings && <div className="modal-backdrop" onClick={() => setShowSettings(false)}><div className="settings-modal panel" onClick={e => e.stopPropagation()}><div className="modal-head"><div><span className="section-kicker">PREFERENCES</span><h2>System settings</h2></div><button className="icon-button" onClick={() => setShowSettings(false)}><X size={18}/></button></div><div className="setting-line"><div><b>Backend API</b><span>{API_BASE}</span></div><StatusPill tone={backendStatus === "online" ? "green" : "amber"}>{backendStatus.toUpperCase()}</StatusPill></div><div className="setting-line"><div><b>Voice input</b><span>Browser speech recognition</span></div><StatusPill tone={micSupported ? "green" : "amber"}>{micSupported ? "AVAILABLE" : "UNAVAILABLE"}</StatusPill></div><div className="setting-line"><div><b>Spoken responses</b><span>JARVIS reads replies aloud</span></div><button className="text-button" onClick={() => { setVoiceOutputOn(v => !v); if (voiceOutputOn) { window.speechSynthesis?.cancel(); setIsSpeaking(false); } }}>{voiceOutputOn ? "ON" : "OFF"}</button></div><div className="setting-line voice-setting"><div><b>English voice</b><span>Choose the clearest voice available on this computer</span></div><select value={selectedVoiceURI} onChange={e => setSelectedVoiceURI(e.target.value)}><option value="">System default</option>{voiceChoices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name} · {v.lang}</option>)}</select></div><div className="setting-line"><div><b>Zapier bridge</b><span>Workflow trigger and Catch Hook configuration</span></div><StatusPill tone={zapierStatus === "connected" ? "green" : "amber"}>{zapierStatus.toUpperCase()}</StatusPill></div><div className="security-note"><ShieldCheck size={17}/><span>JARVIS is in foundation mode. No external action is executed from this screen without a configured, permission-scoped integration.</span></div><button className="text-button" onClick={() => { setMessages([{ role: "assistant", text: "Conversation history cleared. I'm ready for your next command.", time: "NOW" }]); localStorage.removeItem("jarvis-messages"); window.speechSynthesis?.cancel(); setIsSpeaking(false); }}>Clear conversation history</button><button className="primary-action full" onClick={() => setShowSettings(false)}>Done <Check size={15}/></button></div></div>}
    </div>
  );
}

export default App;
