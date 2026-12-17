import { Component, createSignal, For, onMount, Show } from 'solid-js';
import styles from './ServerOverrideBanner.module.scss';
import { activeServerOverrides, clearServerOverrides } from '../../lib/serverOverrides';

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// Always visible while the app talks to a non-Primal cache, upload or media server. It is drawn
// by the app from local settings, so the other server can't hide it.
const ServerOverrideBanner: Component = () => {
  const [overrides, setOverrides] = createSignal(activeServerOverrides());

  onMount(() => setOverrides(activeServerOverrides()));

  const switchBack = () => {
    clearServerOverrides();
    // The upload server is read when the app starts: reload so every connection uses the defaults.
    window.location.reload();
  };

  return (
    <Show when={overrides().length > 0}>
      <div class={styles.banner} role="status">
        <span>
          You are connected to a non-Primal server:{' '}
          <For each={overrides()}>
            {(o, i) => <><span class={styles.host}>{hostOf(o.url)}</span>{i() < overrides().length - 1 ? ', ' : ''}</>}
          </For>
        </span>
        <button onClick={switchBack}>Switch back to Primal's servers</button>
      </div>
    </Show>
  );
};

export default ServerOverrideBanner;
