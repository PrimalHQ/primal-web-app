import { Component } from 'solid-js';
import { hookForDev } from '../../../lib/devTools';
import { PrimalNote } from '../../../types/primal';
import ParsedNote from '../../ParsedNote/ParsedNote';
import NoteFooter from '../NoteFooter/NoteFooter';
import NoteHeader from '../NoteHeader/NoteHeader';
import NoteTranslationControl, { createNoteTranslation } from '../NoteTranslationControl';

import styles from './NotePrimary.module.scss';


const NotePrimary: Component<{ note: PrimalNote, id?: string }> = (props) => {
  const translation = createNoteTranslation(() => props.note);

  return (
    <div
      id={props.id}
      class={styles.post}
      data-event={props.note.post.id}
      data-event-bech32={props.note.post.noteId}
    >
      <div class={styles.border}></div>
      <NoteHeader note={props.note} primary={true} />
      <div class={styles.content}>

        <div class={styles.message}>
          <ParsedNote note={translation.displayedNote()} width={Math.min(574, window.innerWidth)} />
        </div>

        <NoteTranslationControl
          content={props.note.content}
          isTranslated={translation.isTranslated()}
          isLoading={translation.isLoading()}
          sourceLanguage={translation.sourceLanguage()}
          error={translation.error()}
          onTranslate={translation.translate}
          onShowOriginal={translation.showOriginal}
        />

        <NoteFooter note={props.note} wide={true} />
      </div>
    </div>
  )
}

export default hookForDev(NotePrimary);
