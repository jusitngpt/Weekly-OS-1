import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Link } from "wouter";
import {
  Calendar,
  ChevronRight,
  Clock,
  FileText,
  Loader2,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import type { MeetingSummary, PriorityReport } from "@shared/schema";

interface ReportWithDetails extends PriorityReport {
  meetings: MeetingSummary[];
}

export default function Meetings() {
  const { data: report, isLoading } = useQuery<ReportWithDetails>({
    queryKey: ["/api/reports/latest"],
  });

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <div>
          <Skeleton className="h-8 w-48 mb-2" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="grid gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-64" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-16 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const meetings = report?.meetings || [];

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight" data-testid="text-page-title">
          Meeting Summaries
        </h1>
        <p className="text-muted-foreground mt-1">
          Detailed analysis of your meetings from last week
        </p>
      </div>

      {meetings.length === 0 ? (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-4">
                <Calendar className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-medium mb-2">No Meetings Found</h3>
              <p className="text-muted-foreground max-w-sm mb-6">
                Generate a priorities report from the dashboard to analyze your calendar meetings.
              </p>
              <Link href="/">
                <Button data-testid="button-go-dashboard">Go to Dashboard</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : (
        <ScrollArea className="h-[calc(100vh-180px)]">
          <div className="grid gap-4 pr-4">
            {meetings.map((meeting) => (
              <MeetingDetailCard key={meeting.id} meeting={meeting} />
            ))}
          </div>
        </ScrollArea>
      )}
    </div>
  );
}

function MeetingDetailCard({ meeting }: { meeting: MeetingSummary }) {
  const attendees = (meeting.attendees as string[]) || [];
  const files = (meeting.relatedFiles as { id: string; name: string; mimeType: string; webViewLink?: string }[]) || [];

  return (
    <Card className="hover-elevate" data-testid={`card-meeting-detail-${meeting.id}`}>
      <CardHeader>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-lg line-clamp-2">{meeting.title}</CardTitle>
            <CardDescription className="flex items-center gap-4 mt-2 flex-wrap">
              <span className="flex items-center gap-1">
                <Calendar className="h-4 w-4" />
                {format(new Date(meeting.startTime), "EEEE, MMMM d, yyyy")}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-4 w-4" />
                {format(new Date(meeting.startTime), "h:mm a")} -{" "}
                {format(new Date(meeting.endTime), "h:mm a")}
              </span>
            </CardDescription>
          </div>
          <Link href={`/meetings/${meeting.id}`}>
            <Button variant="ghost" size="icon" data-testid={`button-view-meeting-${meeting.id}`}>
              <ChevronRight className="h-5 w-5" />
            </Button>
          </Link>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {meeting.summary && (
          <div>
            <h4 className="text-sm font-medium mb-2">Summary</h4>
            <p className="text-sm text-muted-foreground">{meeting.summary}</p>
          </div>
        )}

        {meeting.outcomes && (
          <div>
            <h4 className="text-sm font-medium mb-2">Key Outcomes</h4>
            <p className="text-sm text-muted-foreground">{meeting.outcomes}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 pt-2">
          {attendees.length > 0 && (
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <div className="flex flex-wrap gap-1">
                {attendees.slice(0, 3).map((attendee, i) => (
                  <Badge key={i} variant="secondary" className="text-xs">
                    {attendee.split("@")[0]}
                  </Badge>
                ))}
                {attendees.length > 3 && (
                  <Badge variant="secondary" className="text-xs">
                    +{attendees.length - 3} more
                  </Badge>
                )}
              </div>
            </div>
          )}

          {files.length > 0 && (
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">
                {files.length} related file{files.length !== 1 ? "s" : ""}
              </span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
