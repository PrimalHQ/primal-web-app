import { Component, Match, Show, Switch } from 'solid-js';
import { EMBED_SANDBOX, EmbedProvider, embedUrl, isAppleMusicSong } from '../../lib/embeds';
import { safeUrl } from '../../lib/url';

// One embedded player. The frame URL is rebuilt from the link by lib/embeds.ts; a link that doesn't
// match the provider's known shapes is shown as a plain link instead of a frame.
const EmbedFrame: Component<{
  provider: EmbedProvider,
  url: string,
  class?: string,
}> = (props) => {
  const src = () => embedUrl(props.provider, props.url);

  return (
    <Show
      when={src()}
      fallback={
        <a href={safeUrl(props.url)} target="_blank" rel="noopener noreferrer">{props.url}</a>
      }
    >
      <Switch>
        <Match when={props.provider === 'youtube'}>
          <iframe
            class={`w-max ${props.class || ''}`}
            src={src()}
            title="YouTube video player"
            // @ts-ignore no property
            frameBorder="0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            sandbox={EMBED_SANDBOX}
            allowFullScreen
          ></iframe>
        </Match>

        <Match when={props.provider === 'spotify'}>
          <iframe
            class={props.class}
            style="borderRadius: 12"
            src={src()}
            width="100%"
            height="352"
            // @ts-ignore no property
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            sandbox={EMBED_SANDBOX}
            loading="lazy"
          ></iframe>
        </Match>

        <Match when={props.provider === 'twitch'}>
          <iframe
            class={`w-max ${props.class || ''}`}
            src={src()}
            sandbox={EMBED_SANDBOX}
            allowfullscreen
          ></iframe>
        </Match>

        <Match when={props.provider === 'mixcloud'}>
          <div class={props.class}>
            <iframe
              title="MixCloud player"
              width="100%"
              height="120"
              // @ts-ignore no property
              frameBorder="0"
              sandbox={EMBED_SANDBOX}
              src={src()}
            ></iframe>
          </div>
        </Match>

        <Match when={props.provider === 'soundcloud'}>
          <iframe
            class={props.class}
            width="100%"
            height="166"
            // @ts-ignore no property
            scrolling="no"
            allow="autoplay"
            sandbox={EMBED_SANDBOX}
            src={src()}
          ></iframe>
        </Match>

        <Match when={props.provider === 'applemusic'}>
          <iframe
            class={props.class}
            allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
            // @ts-ignore no property
            frameBorder="0"
            height={`${isAppleMusicSong(src() || '') ? 175 : 450}`}
            style="width: 100%; maxWidth: 660; overflow: hidden; background: transparent;"
            sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
            src={src()}
          ></iframe>
        </Match>

        <Match when={props.provider === 'tidal'}>
          <iframe
            class={props.class}
            src={src()}
            width="508"
            height="520"
            allow="encrypted-media"
            sandbox="allow-same-origin allow-scripts allow-forms allow-popups"
            title="TIDAL Embed Player"
          />
        </Match>

        <Match when={props.provider === 'rumble'}>
          <iframe
            class={props.class}
            style="width: 100%; height: 300px;"
            src={src()}
            allowfullscreen
            // @ts-ignore
            scrolling="no"
            allow="encrypted-media;"
            sandbox={EMBED_SANDBOX}
          ></iframe>
        </Match>

        <Match when={props.provider === 'wavlake'}>
          <iframe
            class={props.class}
            style="borderRadius: 12"
            src={src()}
            width="100%"
            height="380"
            // @ts-ignore no property
            frameBorder="0"
            sandbox={EMBED_SANDBOX}
            loading="lazy"
          ></iframe>
        </Match>
      </Switch>
    </Show>
  );
};

export default EmbedFrame;
