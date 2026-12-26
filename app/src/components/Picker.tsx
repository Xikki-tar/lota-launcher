import { useEffect, useRef, useState } from "react";
import styles from "./Picker.module.css";

interface Props {
  id: string;
  options: string[];
  selected: number;
  choose: (index: number) => void;
  empty?: string;
}

export default function Picker({ id, options, selected, choose, empty }: Props) {
  const [active, set_active] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const expanded = active !== null && active >= 0 && active < options.length;

  useEffect(() => {
    if (active !== null) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function select_option(index: number) {
    set_active(null);
    if (index !== selected) choose(index);
  }

  function handle_key(event: React.KeyboardEvent<HTMLButtonElement>) {
    const index = expanded ? active : Math.max(0, selected);
    switch (event.key) {
      case "ArrowDown": set_active((index + 1) % options.length); break;
      case "ArrowUp": set_active((index + options.length - 1) % options.length); break;
      case "Home": set_active(0); break;
      case "End": set_active(options.length - 1); break;
      case "Escape":
        if (!expanded) return;
        set_active(null);
        break;
      case "Enter":
      case " ":
        if (expanded) select_option(index);
        else set_active(index);
        break;
      default: return;
    }
    event.preventDefault();
  }

  return (
    <div className={styles.picker}>
      <button id={id + "_picker"} type="button" role="combobox" disabled={!options.length}
        aria-expanded={expanded} aria-labelledby={id + "_label"} aria-controls={id + "_options"}
        aria-activedescendant={expanded ? id + "_" + active : undefined}
        onClick={event => { event.currentTarget.focus(); set_active(expanded ? null : Math.max(0, selected)); }}
        onBlur={() => set_active(null)} onKeyDown={handle_key}>
        <span title={options[selected]}>{options[selected] ?? empty}</span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6l5 5 5-5" /></svg>
      </button>
      <div ref={list} id={id + "_options"} role="listbox" aria-labelledby={id + "_label"} hidden={!expanded}>
        {options.map((label, index) => (
          <div key={index} id={id + "_" + index} role="option" aria-selected={index === selected}
            data-active={active === index || undefined} onMouseDown={event => event.preventDefault()}
            onMouseMove={() => set_active(index)} onClick={() => select_option(index)}>
            <span title={label}>{label}</span>
            {index === selected && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m2 8 4 4 8-8" /></svg>}
          </div>
        ))}
      </div>
    </div>
  );
}
