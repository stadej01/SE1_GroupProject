import { useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";

interface NodeFields { id: string; speaker: string; dialogue: string }
interface Options {
  canAdd(): boolean;
  exists(id: string): boolean;
  add(fields: NodeFields): void;
}

const fields = [
  { name: "id", label: "Node ID", placeholder: "New_Dialogue_Node" },
  { name: "speaker", label: "Speaker", placeholder: "Narrator" },
  { name: "dialogue", label: "First line", placeholder: "New dialogue line" },
] as const;

function NewNodeForm({ options, close }: { options: Options; close(): void }) {
  const [errors, setErrors] = useState<Partial<NodeFields>>({});
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement).value.trim();
    const id = value("id"), speaker = value("speaker"), dialogue = value("dialogue");
    const next: Partial<NodeFields> = {};
    if (!options.canAdd()) next.id = "Parse the Markdown before adding a node.";
    else if (!id) next.id = "Enter a node ID.";
    else if (!/^\w+$/.test(id)) next.id = "Use letters, numbers and underscores only.";
    else if (options.exists(id)) next.id = `${id} already exists.`;
    if (!speaker) next.speaker = "Enter a speaker.";
    else if (!/^\w[\w ]*$/.test(speaker)) next.speaker = "Enter a speaker using letters, numbers, spaces, or underscores.";
    if (!dialogue) next.dialogue = "Enter the first line of dialogue.";
    setErrors(next);
    const invalid = Object.keys(next)[0];
    if (invalid) { (form.elements.namedItem(invalid) as HTMLInputElement).focus(); return; }
    options.add({ id, speaker, dialogue });
    close();
  }
  return <form className="new-node-form" aria-label="New node" onSubmit={submit} noValidate>
    {fields.map(({ name, label, placeholder }) => <label key={name}>
      {label}<Input name={name} placeholder={placeholder} autoComplete="off" autoFocus={name === "id"}
        required aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `new-${name}-error` : undefined}/>
      {errors[name] && <small id={`new-${name}-error`} role="alert">{errors[name]}</small>}
    </label>)}
    <div><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit">Add node</Button></div>
  </form>;
}

export function mountNewNodeForm(menu: HTMLDetailsElement, options: Options) {
  const root = createRoot(menu.querySelector(".toolbar-panel")!);
  const close = () => { menu.open = false; menu.querySelector("summary")!.focus(); };
  menu.addEventListener("toggle", () => {
    root.render(menu.open ? <NewNodeForm options={options} close={close}/> : null);
  });
}
