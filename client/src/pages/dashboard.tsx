import { useQuery, useMutation } from "@tanstack/react-query";
import { format, startOfWeek, endOfWeek, subWeeks } from "date-fns";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  Users,
  Zap,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Progress } from "@/components/ui/progress";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { PriorityReport, MeetingSummary, ActionItem } from "@shared/schema";

interface ReportWithDetails extends PriorityReport {
  meetings: MeetingSummary[];
  actionItems: ActionItem[];
}

export default function Dashboard() {
  const { toast } = useToast();
  const lastWeekStart = startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 });
  const lastWeekEnd = endOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 });

  const { data: report, isLoading: reportLoading, refetch } = useQuery<ReportWithDetails>({
    queryKey: ["/api/reports/latest"],
  });

  const generateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/reports/generate");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports/latest"] });
      toast({
        title: "Report Generation Started",
        description: "Your Monday priorities are being generated. This may take a few minutes.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Generation Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const toggleActionItem = useMutation({
    mutationFn: async ({ id, isComplete }: { id: number; isComplete: boolean }) => {
      const res = await apiRequest("PATCH", `/api/action-items/${id}`, { isComplete });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/reports/latest"] });
    },
  });

  const highPriorityItems = report?.actionItems?.filter(
    (item) => item.priority === "high" && !item.isComplete
  ) || [];
  const mediumPriorityItems = report?.actionItems?.filter(
    (item) => item.priority === "medium" && !item.isComplete
  ) || [];
  const completedItems = report?.actionItems?.filter((item) => item.isComplete) || [];
  const totalItems = report?.actionItems?.length || 0;
  const completedCount = completedItems.length;
  const progressPercent = totalItems > 0 ? (completedCount / totalItems) * 100 : 0;

  if (reportLoading) {
    return (
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <Skeleton className="h-8 w-64 mb-2" />
            <Skeleton className="h-4 w-48" />
          </div>
          <Skeleton className="h-10 w-40" />
        </div>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i}>
              <CardHeader className="pb-2">
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-16" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-40" />
            </CardHeader>
            <CardContent className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <Skeleton className="h-6 w-40" />
            </CardHeader>
            <CardContent className="space-y-4">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight" data-testid="text-page-title">
            Monday Priorities
          </h1>
          <p className="text-muted-foreground mt-1" data-testid="text-date-range">
            Week of {format(lastWeekStart, "MMM d")} - {format(lastWeekEnd, "MMM d, yyyy")}
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="default"
            onClick={() => refetch()}
            disabled={generateMutation.isPending}
            data-testid="button-refresh"
          >
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
          <Button
            onClick={() => generateMutation.mutate()}
            disabled={generateMutation.isPending || report?.status === "processing"}
            data-testid="button-generate"
          >
            {generateMutation.isPending || report?.status === "processing" ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Play className="h-4 w-4 mr-2" />
                Generate Report
              </>
            )}
          </Button>
        </div>
      </div>

      {report?.status === "processing" && (
        <Card className="border-primary/50 bg-primary/5">
          <CardContent className="pt-6">
            <div className="flex items-center gap-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <Loader2 className="h-5 w-5 text-primary animate-spin" />
              </div>
              <div className="flex-1">
                <p className="font-medium">Report is being generated</p>
                <p className="text-sm text-muted-foreground">
                  Analyzing your calendar, files, and notes. This may take a few minutes.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {!report && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-4">
                <Zap className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-medium mb-2">No Report Yet</h3>
              <p className="text-muted-foreground max-w-sm mb-6">
                Generate your first Monday priorities report to see insights from your calendar, meetings, and notes.
              </p>
              <Button onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending} data-testid="button-generate-first">
                {generateMutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Generating...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 mr-2" />
                    Generate First Report
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {report && report.status === "completed" && (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Meetings Analyzed
                </CardTitle>
                <Calendar className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold" data-testid="stat-meetings-count">
                  {report.meetings?.length || 0}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Action Items
                </CardTitle>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold" data-testid="stat-action-items-count">
                  {totalItems}
                </div>
                <Progress value={progressPercent} className="mt-2 h-2" />
                <p className="text-xs text-muted-foreground mt-1">
                  {completedCount} of {totalItems} completed
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  High Priority
                </CardTitle>
                <AlertCircle className="h-4 w-4 text-destructive" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold text-destructive" data-testid="stat-high-priority-count">
                  {highPriorityItems.length}
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Related Files
                </CardTitle>
                <FileText className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold" data-testid="stat-files-count">
                  {report.meetings?.reduce((acc, m) => acc + (m.relatedFiles?.length || 0), 0) || 0}
                </div>
              </CardContent>
            </Card>
          </div>

          {report.executiveSummary && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Zap className="h-5 w-5" />
                  Executive Summary
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div 
                  className="prose prose-sm dark:prose-invert max-w-none text-muted-foreground"
                  data-testid="text-executive-summary"
                >
                  {report.executiveSummary.split('\n').map((line, idx) => {
                    if (line.startsWith('**') && line.endsWith('**')) {
                      return (
                        <h3 key={idx} className="text-base font-semibold text-foreground mt-4 mb-2 first:mt-0">
                          {line.replace(/\*\*/g, '')}
                        </h3>
                      );
                    }
                    if (line.match(/^\d+\./)) {
                      return (
                        <div key={idx} className="flex gap-2 ml-2 my-1">
                          <span className="text-primary font-medium">{line.split('.')[0]}.</span>
                          <span>{line.substring(line.indexOf('.') + 1).trim()}</span>
                        </div>
                      );
                    }
                    if (line.startsWith('- ')) {
                      return (
                        <div key={idx} className="flex gap-2 ml-2 my-1">
                          <span className="text-primary">-</span>
                          <span>{line.substring(2)}</span>
                        </div>
                      );
                    }
                    if (line.trim()) {
                      return <p key={idx} className="my-2">{line}</p>;
                    }
                    return null;
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <AlertCircle className="h-5 w-5 text-destructive" />
                  Priority Action Items
                </CardTitle>
                <CardDescription>Items requiring immediate attention</CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[320px] pr-4">
                  {highPriorityItems.length === 0 && mediumPriorityItems.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <CheckCircle2 className="h-8 w-8 text-muted-foreground mb-2" />
                      <p className="text-sm text-muted-foreground">All caught up!</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {highPriorityItems.map((item) => (
                        <ActionItemCard
                          key={item.id}
                          item={item}
                          onToggle={(isComplete) =>
                            toggleActionItem.mutate({ id: item.id, isComplete })
                          }
                        />
                      ))}
                      {mediumPriorityItems.slice(0, 3).map((item) => (
                        <ActionItemCard
                          key={item.id}
                          item={item}
                          onToggle={(isComplete) =>
                            toggleActionItem.mutate({ id: item.id, isComplete })
                          }
                        />
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  Recent Meetings
                </CardTitle>
                <CardDescription>Summaries from last week</CardDescription>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-[320px] pr-4">
                  {!report.meetings?.length ? (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <Calendar className="h-8 w-8 text-muted-foreground mb-2" />
                      <p className="text-sm text-muted-foreground">No meetings found</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {report.meetings.slice(0, 5).map((meeting) => (
                        <MeetingCard key={meeting.id} meeting={meeting} />
                      ))}
                    </div>
                  )}
                </ScrollArea>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function ActionItemCard({
  item,
  onToggle,
}: {
  item: ActionItem;
  onToggle: (isComplete: boolean) => void;
}) {
  return (
    <div
      className="flex items-start gap-3 p-3 rounded-lg border bg-card hover-elevate cursor-pointer"
      onClick={() => onToggle(!item.isComplete)}
      data-testid={`card-action-item-${item.id}`}
    >
      <div
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border mt-0.5 ${
          item.isComplete
            ? "bg-primary border-primary"
            : "border-input"
        }`}
      >
        {item.isComplete && <CheckCircle2 className="h-3 w-3 text-primary-foreground" />}
      </div>
      <div className="flex-1 min-w-0">
        <p
          className={`text-sm ${
            item.isComplete ? "line-through text-muted-foreground" : ""
          }`}
        >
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
  );
}

function MeetingCard({ meeting }: { meeting: MeetingSummary }) {
  return (
    <div
      className="p-3 rounded-lg border bg-card hover-elevate"
      data-testid={`card-meeting-${meeting.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <h4 className="font-medium text-sm line-clamp-1">{meeting.title}</h4>
        <span className="text-xs text-muted-foreground shrink-0">
          {format(new Date(meeting.startTime), "MMM d")}
        </span>
      </div>
      {meeting.summary && (
        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
          {meeting.summary}
        </p>
      )}
      <div className="flex items-center gap-3 mt-2">
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Users className="h-3 w-3" />
          <span>{(meeting.attendees as string[])?.length || 0}</span>
        </div>
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Clock className="h-3 w-3" />
          <span>{format(new Date(meeting.startTime), "h:mm a")}</span>
        </div>
        {meeting.relatedFiles && (meeting.relatedFiles as any[]).length > 0 && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <FileText className="h-3 w-3" />
            <span>{(meeting.relatedFiles as any[]).length}</span>
          </div>
        )}
      </div>
    </div>
  );
}
