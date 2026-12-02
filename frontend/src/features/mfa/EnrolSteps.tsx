const STEPS = ['Password', 'Authenticator app', 'Recovery codes'];

/** Where the person is in the three steps of setting up two-step sign-in. */
export function EnrolSteps({ current }: { current: number }) {
  return (
    <ol aria-label="Steps" className="mb-5 grid grid-cols-3 gap-2 text-xs">
      {STEPS.map((name, i) => (
        <li
          key={name}
          aria-current={i === current ? 'step' : undefined}
          className={`border-t-4 pt-1.5 ${i <= current ? 'border-primary font-semibold' : 'border-border text-muted-foreground'}`}
        >
          {i + 1}. {name}
        </li>
      ))}
    </ol>
  );
}
