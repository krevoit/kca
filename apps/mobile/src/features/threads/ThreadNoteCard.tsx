import {
  ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH,
  type EnvironmentId,
  type ThreadId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react-native";
import { useCallback, useState } from "react";
import { Alert, Pressable, TextInput, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";

/**
 * Sticky user note on a thread, mirroring the web ThreadNoteCard.
 *
 * Collapsed to a chip by default; expands to view or edit. Kept slim so it
 * never covers the composer. View-only by construction: the note lives on
 * thread metadata and no agent path reads it.
 */
export function ThreadNoteCard({
  environmentId,
  threadId,
  note,
  canEdit,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly note: string | null | undefined;
  readonly canEdit: boolean;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const updateThreadMetadata = useAtomCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });

  const startEditing = useCallback(() => {
    setDraft(note ?? "");
    setEditing(true);
    setExpanded(true);
  }, [note]);

  const saveNote = useCallback(async () => {
    if (draft.length > ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH) return;
    const result = await updateThreadMetadata({
      environmentId,
      input: { threadId, note: draft.trim().length === 0 ? null : draft },
    });
    if (result._tag === "Failure") {
      Alert.alert(gt`Could not save note`, gt`The note could not be saved. Try again.`);
      return;
    }
    setEditing(false);
  }, [draft, environmentId, gt, threadId, updateThreadMetadata]);

  const removeNote = useCallback(() => {
    Alert.alert(gt`Remove note?`, gt`This removes the note from the thread.`, [
      { text: gt`Cancel`, style: "cancel" },
      {
        text: gt`Remove`,
        style: "destructive",
        onPress: () => {
          void updateThreadMetadata({ environmentId, input: { threadId, note: null } }).then(
            (result) => {
              if (result._tag === "Failure") {
                Alert.alert(
                  gt`Could not remove note`,
                  gt`The note could not be removed. Try again.`,
                );
                return;
              }
              setEditing(false);
              setExpanded(false);
            },
          );
        },
      },
    ]);
  }, [environmentId, gt, threadId, updateThreadMetadata]);

  if ((note === null || note === undefined || note.length === 0) && !editing && !canEdit)
    return null;
  const showEmptyAffordance = note === null || note === undefined || note.length === 0;
  const hasNote = !showEmptyAffordance;

  const tooLong = draft.length > ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH;

  if (!expanded && !editing) {
    // Collapsed chip, mirroring web. Visible whenever there is something to
    // open: an existing note, or the add affordance on capable servers.
    // Slim by design so it never covers the feed or composer.
    if (!hasNote && !canEdit) return null;
    return (
      <View className="mx-4 mb-1.5 flex-row">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hasNote ? gt`Open note` : gt`Add a note to this thread`}
          onPress={() => (hasNote ? setExpanded(true) : startEditing())}
          className="flex-row items-center gap-1.5 rounded-full border border-adaptive-amber-500-a45 px-2.5 py-1.5"
        >
          <Text className="text-xs font-medium text-adaptive-amber-700-300">
            {hasNote ? gt`● Note` : gt`+ Note`}
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View className="mx-4 mb-1.5 max-h-72 rounded-xl border border-adaptive-neutral-200-white-a6 bg-adaptive-amber-500-a12-a16 px-3 py-2">
      <View className="flex-row items-center gap-1.5">
        <Text className="text-xs font-semibold text-adaptive-amber-700-300">
          <T>Note</T>
        </Text>
        <View className="ml-auto flex-row items-center gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={gt`Close note`}
            onPress={() => {
              setExpanded(false);
              setEditing(false);
            }}
          >
            <Text className="text-xs font-medium text-muted-foreground">
              <T>Close</T>
            </Text>
          </Pressable>
          {!editing && canEdit && !showEmptyAffordance ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Edit note`}
                onPress={startEditing}
              >
                <Text className="text-xs font-medium text-adaptive-amber-700-300">
                  <T>Edit</T>
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Remove note`}
                onPress={removeNote}
              >
                <Text className="text-xs font-medium text-adaptive-amber-700-300">
                  <T>Remove</T>
                </Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </View>
      {editing ? (
        <View>
          <TextInput
            aria-label={gt`Thread note`}
            multiline
            numberOfLines={3}
            maxLength={ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH + 100}
            placeholder={gt`Jot down context for yourself…`}
            className="mt-1.5 min-h-16 text-sm text-foreground"
            value={draft}
            onChangeText={setDraft}
          />
          {tooLong ? (
            <Text className="pt-1 text-xs text-destructive">
              <T>
                Notes can contain up to{" "}
                <Var>{ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH.toLocaleString()}</Var> characters.
              </T>
            </Text>
          ) : null}
          <View className="mt-1.5 flex-row items-center justify-between">
            <Text className="text-xs text-muted-foreground tabular-nums">
              {draft.length.toLocaleString()}/
              {ORCHESTRATION_V2_THREAD_NOTE_MAX_LENGTH.toLocaleString()}
            </Text>
            <View className="flex-row items-center gap-3">
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Cancel editing note`}
                onPress={() => {
                  setEditing(false);
                  if (!hasNote) setExpanded(false);
                }}
              >
                <Text className="text-xs font-medium text-muted-foreground">
                  <T>Cancel</T>
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={gt`Save note`}
                disabled={tooLong}
                onPress={() => void saveNote()}
              >
                <Text className={cn("text-xs font-semibold", tooLong && "opacity-40")}>
                  {tooLong ? gt`Shorten note` : gt`Save`}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : showEmptyAffordance ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={gt`Add a note to this thread`}
          onPress={startEditing}
          className="mt-1 flex-row items-center gap-1.5 rounded-lg border border-dashed border-adaptive-neutral-200-white-a6 px-2.5 py-2"
        >
          <Text className="text-sm text-adaptive-amber-700-300">
            <T>Add a note…</T>
          </Text>
        </Pressable>
      ) : (
        <Text className="mt-1 text-sm">{note}</Text>
      )}
    </View>
  );
}
