import React, { useRef, useState } from "react";
import { CdsIcon } from "../cds-core.mjs";
import "./tool-sidebar.css";

const tools = [
  ["changes", "Changes", "ChangesPlusMinus", "⇧⌘D"],
  ["preview", "Browser", "Globe", "⇧⌘B"],
  ["files", "Files", "Folder", "⇧⌘F"],
  ["terminal", "Terminal", "CommandLinePrompt", "⌘J"],
  ["sideChat", "Side chat", "Chats", "⌘;"],
];

export function ToolSidebar({ onClose, onPick, unavailable }) {
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState("");
  const add = useRef(null);
  const list = () => tools.map(([id, label, icon, keys]) =>
    <button key={id} title={unavailable[id] || label} onClick={() => {
      setMenu(false);
      if (unavailable[id]) return setHint(unavailable[id]);
      onPick(id);
    }}>
      <CdsIcon name={icon} size="md" />{label}<kbd>{keys}</kbd>
    </button>);
  return <aside className="duet-tools" aria-label="Tools" onKeyDown={e => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    if (menu) { setMenu(false); add.current.focus(); } else onClose();
  }}>
    <header>
      <button ref={add} aria-label="Add pane" aria-expanded={menu} onClick={() => setMenu(!menu)}><CdsIcon name="Add" size="md" /></button>
      <button aria-label="Hide tools" onClick={onClose}><CdsIcon name="SidebarRight" size="md" /></button>
    </header>
    <div className="duet-tool-body" onClick={() => setMenu(false)}>
      <div className="duet-tool-list">{list()}{hint && <p role="status">{hint}</p>}</div>
    </div>
    {menu && <div className="duet-tool-list duet-tool-menu" onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== add.current) setMenu(false);
    }}>{list()}</div>}
  </aside>;
}
