import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { useState } from "react";
import {
  FileImage,
  FileText,
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { Note } from "@shared/schema";

export default function Notes() {
  const { toast } = useToast();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);

  const { data: notes, isLoading } = useQuery<Note[]>({
    queryKey: ["/api/notes"],
  });

  const syncNotesMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/notes/sync");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      toast({
        title: "Notes Synced",
        description: "Your notes have been synced from Google Drive.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Sync Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const processNoteMutation = useMutation({
    mutationFn: async (noteId: number) => {
      const res = await apiRequest("POST", `/api/notes/${noteId}/process`);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
      setSelectedNote(data);
      toast({
        title: "Note Processed",
        description: "Contextual insights have been generated for this note.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Processing Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const filteredNotes = notes?.filter((note) =>
    note.title.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Skeleton className="h-8 w-48 mb-2" />
            <Skeleton className="h-4 w-64" />
          </div>
          <Skeleton className="h-10 w-32" />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-1">
            <Skeleton className="h-12 w-full mb-4" />
            <div className="space-y-2">
              {[1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          </div>
          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <Skeleton className="h-6 w-48" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-64 w-full" />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight" data-testid="text-page-title">
            Notes Contextualizer
          </h1>
          <p className="text-muted-foreground mt-1">
            AI-powered insights for your handwritten and digital notes
          </p>
        </div>
        <Button
          onClick={() => syncNotesMutation.mutate()}
          disabled={syncNotesMutation.isPending}
          data-testid="button-sync-notes"
        >
          {syncNotesMutation.isPending ? (
            <>
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Syncing...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4 mr-2" />
              Sync Notes
            </>
          )}
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-1 space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
              data-testid="input-search-notes"
            />
          </div>

          <ScrollArea className="h-[calc(100vh-280px)]">
            {filteredNotes.length === 0 ? (
              <Card>
                <CardContent className="pt-6">
                  <div className="flex flex-col items-center justify-center py-8 text-center">
                    <FileText className="h-8 w-8 text-muted-foreground mb-2" />
                    <p className="text-sm text-muted-foreground">
                      {notes?.length === 0
                        ? "No notes found. Sync your notes folder to get started."
                        : "No notes match your search."}
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-2 pr-4">
                {filteredNotes.map((note) => (
                  <NoteListItem
                    key={note.id}
                    note={note}
                    isSelected={selectedNote?.id === note.id}
                    onClick={() => setSelectedNote(note)}
                  />
                ))}
              </div>
            )}
          </ScrollArea>
        </div>

        <div className="lg:col-span-2">
          {selectedNote ? (
            <NoteDetailPanel
              note={selectedNote}
              onProcess={() => processNoteMutation.mutate(selectedNote.id)}
              isProcessing={processNoteMutation.isPending}
            />
          ) : (
            <Card>
              <CardContent className="pt-6">
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <FileText className="h-12 w-12 text-muted-foreground mb-4" />
                  <h3 className="text-lg font-medium mb-2">Select a Note</h3>
                  <p className="text-muted-foreground max-w-sm">
                    Choose a note from the list to view its content and generate contextual insights.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function NoteListItem({
  note,
  isSelected,
  onClick,
}: {
  note: Note;
  isSelected: boolean;
  onClick: () => void;
}) {
  const isImage = note.mimeType?.startsWith("image/");

  return (
    <div
      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
        isSelected
          ? "bg-primary/5 border-primary/30"
          : "bg-card hover-elevate"
      }`}
      onClick={onClick}
      data-testid={`card-note-${note.id}`}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-md bg-muted shrink-0">
          {isImage ? (
            <FileImage className="h-5 w-5 text-muted-foreground" />
          ) : (
            <FileText className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-sm line-clamp-1">{note.title}</h4>
          {note.modifiedTime && (
            <p className="text-xs text-muted-foreground mt-1">
              {format(new Date(note.modifiedTime), "MMM d, yyyy")}
            </p>
          )}
          <div className="flex items-center gap-2 mt-2">
            {note.processedAt ? (
              <Badge variant="secondary" className="text-xs">
                <Sparkles className="h-3 w-3 mr-1" />
                Processed
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs">
                Unprocessed
              </Badge>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NoteDetailPanel({
  note,
  onProcess,
  isProcessing,
}: {
  note: Note;
  onProcess: () => void;
  isProcessing: boolean;
}) {
  return (
    <Card data-testid="panel-note-detail">
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <CardTitle className="line-clamp-2">{note.title}</CardTitle>
            <CardDescription className="mt-1">
              {note.modifiedTime && (
                <span>Last modified: {format(new Date(note.modifiedTime), "MMMM d, yyyy 'at' h:mm a")}</span>
              )}
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="default"
              onClick={onProcess}
              disabled={isProcessing}
              data-testid="button-process-note"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Processing...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Generate Insights
                </>
              )}
            </Button>
            {note.webViewLink && (
              <a href={note.webViewLink} target="_blank" rel="noopener noreferrer">
                <Button variant="ghost" size="icon" data-testid="button-open-drive">
                  <ExternalLink className="h-4 w-4" />
                </Button>
              </a>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {note.content && (
          <div>
            <h4 className="text-sm font-medium mb-2">Content</h4>
            <ScrollArea className="h-[200px] rounded-md border p-4">
              <p className="text-sm text-muted-foreground whitespace-pre-wrap" data-testid="text-note-content">
                {note.content}
              </p>
            </ScrollArea>
          </div>
        )}

        {note.contextualInsights && (
          <>
            <Separator />
            <div>
              <h4 className="text-sm font-medium mb-2 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                Contextual Insights
              </h4>
              <div className="rounded-md border p-4 bg-primary/5">
                <p className="text-sm leading-relaxed" data-testid="text-note-insights">
                  {note.contextualInsights}
                </p>
              </div>
            </div>
          </>
        )}

        {note.relatedMeetingIds && (note.relatedMeetingIds as number[]).length > 0 && (
          <>
            <Separator />
            <div>
              <h4 className="text-sm font-medium mb-2">Related Meetings</h4>
              <div className="flex flex-wrap gap-2">
                {(note.relatedMeetingIds as number[]).map((meetingId) => (
                  <Badge key={meetingId} variant="secondary">
                    Meeting #{meetingId}
                  </Badge>
                ))}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
