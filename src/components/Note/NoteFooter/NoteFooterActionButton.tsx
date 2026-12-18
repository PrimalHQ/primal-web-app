import { Component, Show } from 'solid-js';
import { PrimalNote } from '../../../types/primal';

import styles from './NoteFooter.module.scss';
import { isPhone } from '../../../utils';

const buttonTypeClasses: Record<string, string> = {
  zap: styles.zapType,
  like: styles.likeType,
  reply: styles.replyType,
  repost: styles.repostType,
};

const NoteFooterActionButton: Component<{
  type: 'zap' | 'like' | 'reply' | 'repost',
  note: PrimalNote,
  disabled?: boolean,
  highlighted?: boolean,
  onClick?: (e: MouseEvent) => void,
  onMouseDown?: (e: MouseEvent) => void,
  onMouseUp?: (e: MouseEvent) => void,
  onMouseLeave?: (e: MouseEvent) => void,
  onTouchStart?: (e: TouchEvent) => void,
  onTouchEnd?: (e: TouchEvent) => void,
  label: string | number,
  hidden?: boolean,
  title?: string,
  large?: boolean,
  noteType?: 'primary',
  reactionEmoji?: string,
  reactionImageUrl?: string,
}> = (props) => {

  return (
    <button
      id={`btn_${props.type}_${props.note.id}`}
      class={`${styles.stat} ${props.highlighted ? styles.highlighted : ''}`}
      onClick={props.onClick ?? (() => {})}
      onMouseDown={props.onMouseDown ?? (() => {})}
      onMouseUp={props.onMouseUp ?? (() => {})}
      onMouseLeave={props.onMouseLeave ?? (() => {})}
      onTouchStart={props.onTouchStart ?? (() => {})}
      onTouchEnd={props.onTouchEnd ?? (() => {})}
      disabled={props.disabled}
      title={props.title}
    >
      <div class={`${buttonTypeClasses[props.type]} ${props.large ? styles.large : ''}`}>
        <Show
          when={props.reactionImageUrl || props.reactionEmoji}
          fallback={
            <div
              class={`${styles.icon} ${props.large ? styles.large : ''}`}
              style={props.hidden ? 'visibility: hidden': 'visibility: visible'}
            ></div>
          }
        >
          <div
            class={`${styles.reactionEmoji} ${props.large ? styles.large : ''}`}
            style={props.hidden ? 'visibility: hidden': 'visibility: visible'}
          >
            <Show
              when={props.reactionImageUrl}
              fallback={props.reactionEmoji}
            >
              <img
                src={props.reactionImageUrl}
                alt={props.reactionEmoji || 'reaction'}
                class={`${styles.customReactionEmoji} ${props.large ? styles.large : ''}`}
              />
            </Show>
          </div>
        </Show>
        <Show when={!(isPhone() && props.noteType === 'primary')}>
          <div class={styles.statNumber}>{props.label || ''}</div>
        </Show>
      </div>
    </button>
  )
}

export default NoteFooterActionButton;
