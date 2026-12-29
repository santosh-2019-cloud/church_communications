"use client";

import { useEffect } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { Bold, Italic, List, ListOrdered, Undo2, Redo2 } from "lucide-react";

export function RichEditor({
  value,
  onChange,
  onReady,
}: {
  value: string;
  onChange: (value: string) => void;
  onReady?: (editor: Editor) => void;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: false }),
      Link.configure({
        openOnClick: false,
        protocols: ["http", "https", "mailto"],
      }),
    ],
    immediatelyRender: false,
    content: value,
    editorProps: {
      attributes: {
        "aria-label": "Email body",
        role: "textbox",
        "aria-multiline": "true",
        class: "rich-editor",
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });
  const selection = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current?.isActive("bold"),
      italic: current?.isActive("italic"),
      bullet: current?.isActive("bulletList"),
      ordered: current?.isActive("orderedList"),
    }),
  });

  useEffect(() => {
    if (editor && editor.getHTML() !== value)
      editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);
  useEffect(() => {
    if (editor) onReady?.(editor);
  }, [editor, onReady]);

  return (
    <div className="editor-shell">
      <div
        className="editor-toolbar"
        role="toolbar"
        aria-label="Text formatting"
      >
        <button
          type="button"
          title="Bold"
          aria-label="Bold"
          aria-pressed={Boolean(selection?.bold)}
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          <Bold size={16} />
        </button>
        <button
          type="button"
          title="Italic"
          aria-label="Italic"
          aria-pressed={Boolean(selection?.italic)}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          <Italic size={16} />
        </button>
        <span className="toolbar-divider" />
        <button
          type="button"
          title="Bullet list"
          aria-label="Bullet list"
          aria-pressed={Boolean(selection?.bullet)}
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
        >
          <List size={17} />
        </button>
        <button
          type="button"
          title="Numbered list"
          aria-label="Numbered list"
          aria-pressed={Boolean(selection?.ordered)}
          onClick={() => editor?.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered size={17} />
        </button>
        <span className="toolbar-divider" />
        <button
          type="button"
          title="Undo"
          aria-label="Undo"
          onClick={() => editor?.chain().focus().undo().run()}
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          title="Redo"
          aria-label="Redo"
          onClick={() => editor?.chain().focus().redo().run()}
        >
          <Redo2 size={16} />
        </button>
        <span className="toolbar-note">Rich text</span>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
