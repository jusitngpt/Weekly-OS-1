import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, Link } from "wouter";
import { format } from "date-fns";
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { MeetingSummary, ActionItem } from "@shared/schema";

interface MeetingWithActions extends MeetingSummary {
  actionItems: ActionItem[];
}

export default function MeetingDetail() {
  const [, params] = useRoute("/meetings/:id");
  const meetingId = params?.id;

  const { data: meeting, isLoading } = useQuery<MeetingWithActions>({
    queryKey: ["/api/meetings", meetingId],
    enabled: !!meetingId,
  });

  const toggleActionItem = useMutation({
    mutationFn: async ({ id, isComplete }: { id: number; isComplete: boolean }) => {
      const res = await apiRequest("PATCH", `/api/action-items/${id}`, { isComplete });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/meetings", meetingId] });
      queryClient.invalidateQueries({ queryKey: ["/api/reports/latest"] });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center gap-4">
          <Skeleton className="h-10 w-10" />
          <div>
            <Skeleton className="h-8 w-64 mb-2" />
            <Skeleton className="h-4 w-48" />
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <Skeleton className="h-6 w-32" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-24 w-full" />
              </CardContent>
            </Card>
          </div>
          <div>
            <Card>
              <CardHeader>
                <Skeleton className="h-6 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-32 w-full" />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  if (!meeting) {
    return (
      <div className="p-6">
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Calendar className="h-12 w-12 text-muted-foreground mb-4" />
              <h3 className="text-lg font-medium mb-2">Meeting Not Found</h3>
              <p className="text-muted-foreground max-w-sm mb-6">
                This meeting may have been removed or doesn't exist.
              </p>
              <Link href="/meetings">
                <Button data-testid="button-back-meetings">Back to Meetings</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const attendees = (meeting.attendees as string[]) || [];
  const files = (meeting.relatedFiles as { id: string; name: string; mimeType: string; webViewLink?: string }[]) || [];
  const actionItems = meeting.actionItems || [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start gap-4">
        <Link href="/meetings">
          <Button variant="ghost" size="icon" data-testid="button-back">
            <ArrowLeft className="h-5 w-5" />
          </Button>
        </Link>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight line-clamp-2" data-testid="text-meeting-title">
            {meeting.title}
          </h1>
          <div className="flex items-center gap-4 mt-2 text-muted-foreground flex-wrap">
            <span className="flex items-center gap-1">
              <Calendar className="h-4 w-4" />
              {format(new Date(meeting.startTime), "EEEE, MMMM d, yyyy")}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-4 w-4" />
              {format(new Date(meeting.startTime), "h:mm a")} -{" "}
              {format(new Date(meeting.endTime), "h:mm a")}
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-6">
          {meeting.summary && (
            <Card>
              <CardHeader>
                <CardTitle>Summary</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground leading-relaxed" data-testid="text-meeting-summary">
                  {meeting.summary}
                </p>
              </CardContent>
            </Card>
          )}

          {meeting.outcomes && (
            <Card>
              <CardHeader>
                <CardTitle>Key Outcomes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground leading-relaxed" data-testid="text-meeting-outcomes">
                  {meeting.outcomes}
                </p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5" />
                Action Items
              </CardTitle>
              <CardDescription>
                Tasks identified from this meeting
              </CardDescription>
            </CardHeader>
            <CardContent>
              {actionItems.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No action items from this meeting
                </p>
              ) : (
                <div className="space-y-3">
                  {actionItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start gap-3 p-3 rounded-lg border bg-card hover-elevate cursor-pointer"
                      onClick={() => toggleActionItem.mutate({ id: item.id, isComplete: !item.isComplete })}
                      data-testid={`card-action-item-${item.id}`}
                    >
                      <div
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border mt-0.5 ${
                          item.isComplete ? "bg-primary border-primary" : "border-input"
                        }`}
                      >
                        {item.isComplete && (
                          <CheckCircle2 className="h-3 w-3 text-primary-foreground" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm ${item.isComplete ? "line-through text-muted-foreground" : ""}`}>
                          {item.description}
                        </p>
                        <div className="flex items-center gap-2 mt-1">
                          <Badge
                            variant={item.priority === "high" ? "destructive" : "secondary"}
                            className="text-xs"
                          >
                            {item.priority}
                          </Badge>
                          {item.assignee && (
                            <span className="text-xs text-muted-foreground">{item.assignee}</span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Attendees
              </CardTitle>
            </CardHeader>
            <CardContent>
              {attendees.length === 0 ? (
                <p className="text-sm text-muted-foreground">No attendees</p>
              ) : (
                <ScrollArea className="h-[200px]">
                  <div className="space-y-2">
                    {attendees.map((attendee, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 p-2 rounded-md bg-muted/50"
                        data-testid={`text-attendee-${i}`}
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary text-sm font-medium">
                          {attendee.charAt(0).toUpperCase()}
                        </div>
                        <span className="text-sm truncate">{attendee}</span>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Related Files
              </CardTitle>
            </CardHeader>
            <CardContent>
              {files.length === 0 ? (
                <p className="text-sm text-muted-foreground">No related files found</p>
              ) : (
                <ScrollArea className="h-[200px]">
                  <div className="space-y-2">
                    {files.map((file, i) => (
                      <a
                        key={i}
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 p-2 rounded-md bg-muted/50 hover-elevate"
                        data-testid={`link-file-${i}`}
                      >
                        <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="text-sm truncate flex-1">{file.name}</span>
                        <ExternalLink className="h-3 w-3 text-muted-foreground shrink-0" />
                      </a>
                    ))}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
