import { Accessor, ErrorBoundary, For, JSX } from 'solid-js';
import { logError } from '../../lib/logger';

// Drop-in replacement for <For> where each item renders content from other people's events: an
// item that throws while rendering is logged and left out, instead of blanking the whole list
// (and the view around it).
function SafeFor<T extends readonly any[], U extends JSX.Element>(props: {
  each: T | undefined | null | false,
  fallback?: JSX.Element,
  children: (item: T[number], index: Accessor<number>) => U,
}) {
  return (
    <For each={props.each} fallback={props.fallback}>
      {(item, index) => (
        <ErrorBoundary
          fallback={(err) => {
            logError('Skipping an item that failed to render: ', err);
            return <></>;
          }}
        >
          {props.children(item, index)}
        </ErrorBoundary>
      )}
    </For>
  );
}

export default SafeFor;
