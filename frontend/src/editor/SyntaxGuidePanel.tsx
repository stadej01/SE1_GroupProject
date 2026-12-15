import { Check, X } from "lucide-react";
import { Button } from "../components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { PaintedText } from "./PaintedText";
import { lessons, reference } from "./syntaxGuide";

export type GuideTab = "learn" | "reference";

interface GuideProps {
  index: number;
  completed: number[];
  goals: { label: string; done: boolean }[];
  tab: GuideTab;
  practice: boolean;
  blocked: boolean;
  atStart: boolean;
  tutorialUrl?: string;
  homeUrl: string;
  onClose(): void;
  onTab(tab: GuideTab): void;
  onLesson(index: number): void;
  onAnswer(): void;
  onReset(): void;
  onInsert(sample: string, top: boolean): void;
}

function CodeSample({ lines }: { lines: string[] }) {
  return <div className="guide-code">{lines.map((text, index) =>
    <div key={index}><PaintedText text={text} hits={[]} current={null} syntax /></div>)}</div>;
}

function Reference({ tutorialUrl, blocked, onInsert }: Pick<GuideProps, "tutorialUrl" | "blocked" | "onInsert">) {
  return <div className="guide-body">
    {tutorialUrl && <section className="guide-start">
      <h3>New to the syntax?</h3>
      <p>The tutorial teaches it in seven short lessons, on a practice sheet away from your project.</p>
      <a className="btn btn-dark btn-sm" href={tutorialUrl} target="_blank" rel="noopener">Open the tutorial</a>
    </section>}
    {reference.map(group => <section className="guide-group" key={group.title}>
      <h3 className="guide-group-title">{group.title}</h3>
      {group.items.map(item => <section className="guide-item" key={item.name}>
        <h4>{item.name}</h4><p>{item.text}</p>
        {item.samples.map(sample => <div className="guide-sample" key={sample}>
          <CodeSample lines={[sample]} />
          <Button variant="outline" size="xs" className="guide-insert" disabled={blocked}
            aria-label={'Insert ' + sample} onClick={() => onInsert(sample, item.where === "top")}>Insert</Button>
        </div>)}
      </section>)}
    </section>)}
  </div>;
}

function Learn(props: GuideProps) {
  const { index, completed, goals, blocked, atStart, onLesson } = props;
  const lesson = lessons[index];
  const met = goals.filter(goal => goal.done).length;
  const done = met === goals.length;
  const last = index === lessons.length - 1;
  return <>
    <ol className="lesson-steps" aria-label="Lessons">{lessons.map(({ title }, i) => {
      const checked = completed.includes(i);
      return <li key={title}><Button variant="ghost" size="icon-xs" className="lesson-chip" data-done={checked}
        data-state={index === i ? "current" : "other"} aria-current={index === i ? "step" : undefined}
        title={title} aria-label={'Lesson ' + (i + 1) + ': ' + title + (checked ? ', completed' : '')}
        onClick={() => onLesson(i)}>{checked ? <Check aria-hidden="true" /> : i + 1}</Button></li>;
    })}</ol>
    <div className="guide-body" key={index}><section className="lesson">
      <h3><span className="visually-hidden">Lesson {index + 1} of {lessons.length}: </span>{lesson.title}</h3>
      {lesson.paras.map(text => <p key={text}>{text}</p>)}
      {lesson.chunks.map(([where, lines]) => <div key={where}><p className="lesson-where">{where}</p>
        <div className="guide-sample"><CodeSample lines={lines} /></div></div>)}
      <ul className="lesson-goals" aria-label="Goals of this lesson">{goals.map(goal =>
        <li key={goal.label} data-done={goal.done}><span className="goal-mark"><Check aria-hidden="true" /></span>
          <span>{goal.label}<span className="visually-hidden">{goal.done ? ", met" : ", not met"}</span></span></li>)}</ul>
      <p className="visually-hidden" role="status">{met} of {goals.length} goals met</p>
      {last && done && <p className="lesson-done">The scene is complete. Press Playtest to play it, then start a project of your own.</p>}
      <div className="lesson-try">
        <Button variant="outline" size="sm" className="btn btn-sm" disabled={blocked} onClick={props.onAnswer}>Show answer</Button>
        <Button variant="ghost" size="sm" className="btn btn-ghost btn-sm" disabled={blocked || atStart} onClick={props.onReset}>Reset</Button>
      </div>
    </section></div>
    <footer className="guide-foot">
      <Button variant="outline" size="sm" className="btn btn-sm" disabled={index === 0} onClick={() => onLesson(index - 1)}>Back</Button>
      {last ? <a className={'btn btn-sm' + (done ? ' btn-dark' : '')} href={props.homeUrl}>Back to projects</a>
        : <Button variant={done ? "default" : "outline"} size="sm" className={'btn btn-sm' + (done ? ' btn-dark' : '')}
            onClick={() => onLesson(index + 1)}>Next</Button>}
    </footer>
  </>;
}

export default function SyntaxGuide(props: GuideProps) {
  return <>
    <header className="guide-head"><h2>Syntax guide</h2>
      <Button variant="ghost" size="icon-sm" className="btn btn-ghost btn-sm btn-icon"
        aria-label="Close syntax guide" onClick={props.onClose}><X size={16} aria-hidden="true" /></Button>
    </header>
    {props.blocked && <p className="guide-blocked" role="status">Parse to apply your graph edits first.</p>}
    {props.practice ? <Tabs className="guide-contents" value={props.tab}
      onValueChange={value => props.onTab(value === "learn" ? "learn" : "reference")}>
      <TabsList variant="line" className="guide-tabs" aria-label="Syntax guide" activateOnFocus>
        <TabsTrigger className="guide-tab" value="learn">Learn</TabsTrigger>
        <TabsTrigger className="guide-tab" value="reference">Reference</TabsTrigger>
      </TabsList>
      <TabsContent className="guide-panel" value="learn"><Learn {...props} /></TabsContent>
      <TabsContent className="guide-panel" value="reference"><Reference {...props} /></TabsContent>
    </Tabs> : <Reference {...props} />}
  </>;
}
