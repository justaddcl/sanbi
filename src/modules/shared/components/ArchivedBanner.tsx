"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { Archive, CaretDown } from "@phosphor-icons/react";
import { CaretUp } from "@phosphor-icons/react/dist/ssr";
import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@components/ui/alert";
import { Button } from "@components/ui/button";
import { HStack } from "@components/HStack";
import { Text } from "@components/Text";
import { VStack } from "@components/VStack";
import { hasAdminPermissions } from "@lib/permissions/hasAdminPermissions";
import { trpc } from "@lib/trpc";

// This is needed since setting text-amber-900 on the icons doesn't seem to work
const AMBER_900 = "#78350f";

type ArchivedSetBannerProps = {
  itemType: "set";
  setId: string;
  songId?: never;
};

type ArchivedSongBannerProps = {
  itemType: "song";
  songId: string;
  setId?: never;
};

type ArchivedBannerProps = ArchivedSetBannerProps | ArchivedSongBannerProps;

export const getArchivedBannerDescription = (itemType: "set" | "song") => {
  if (itemType === "song") {
    return "This song is hidden from your main library, but it can still appear in search results with an Archived badge. All song history and data are preserved, and you can find it in the archived section.";
  }

  return "This set won't show up in your library or in your searches by default. However, all set history and data are preserved, and you can find it in the archived section.";
};

export const ArchivedBanner: React.FC<ArchivedBannerProps> = ({
  itemType,
  setId,
  songId,
}) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(true);

  const { userId, isLoaded: isAuthLoaded } = useAuth();
  const router = useRouter();

  const { data: userData, error: userQueryError } = trpc.user.getUser.useQuery(
    { userId: userId ?? "" },
    { enabled: Boolean(userId) },
  );
  const userMembership = userData?.memberships?.[0];

  const unarchiveSetMutation = trpc.set.unarchive.useMutation();
  const unarchiveSongMutation = trpc.song.unarchive.useMutation();
  const apiUtils = trpc.useUtils();

  if (!isAuthLoaded || !userData || !!userQueryError || !userMembership) {
    return null;
  }

  const unarchiveSet = (setId: string) => {
    const toastId = toast.loading("Unarchiving set...");

    unarchiveSetMutation.mutate(
      { organizationId: userMembership.organizationId, setId },
      {
        onSuccess() {
          toast.success("Set has been unarchived", { id: toastId });
          void apiUtils.set.get.invalidate({
            organizationId: userMembership.organizationId,
            setId,
          });
        },
        onError(error) {
          toast.error(`Set could not be unarchived: ${error.message}`, {
            id: toastId,
          });
        },
      },
    );
  };

  const unarchiveSong = (songId: string) => {
    unarchiveSongMutation.mutate(
      { organizationId: userMembership.organizationId, songId },
      {
        onSuccess() {
          toast.success("Song has been unarchived");
          router.refresh();
        },
        onError(error) {
          toast.error(`Song could not be unarchived: ${error.message}`);
        },
      },
    );
  };

  const onCtaClick = () => {
    if (itemType === "set") {
      unarchiveSet(setId);
      return;
    }

    unarchiveSong(songId);
  };

  return (
    <Alert className="border-amber-200 bg-amber-50 p-2 md:p-4">
      <HStack className="items-start gap-2">
        <div className="grid h-9 w-6 shrink-0 place-items-center">
          <Archive color={AMBER_900} />
        </div>
        <VStack className="w-full">
          <HStack className="items-center justify-between">
            <AlertTitle className="mb-0 text-amber-900">
              <span className="capitalize">{itemType}</span> is archived
            </AlertTitle>
            <Button
              size="sm"
              variant="ghost"
              className="hover:bg-amber-100"
              onClick={() => {
                setIsExpanded((isExpanded) => !isExpanded);
              }}
            >
              {isExpanded ? (
                <CaretUp color={AMBER_900} />
              ) : (
                <CaretDown color={AMBER_900} />
              )}
            </Button>
          </HStack>
          {isExpanded && (
            <AlertDescription>
              <VStack className="justify-start gap-3">
                <VStack className="gap-1">
                  <Text className="text-amber-700">
                    {getArchivedBannerDescription(itemType)}
                  </Text>
                </VStack>
                {hasAdminPermissions(userMembership) && (
                  <Button
                    variant="link"
                    size="sm"
                    className="self-start p-0 text-amber-900"
                    onClick={onCtaClick}
                  >
                    Unarchive this {itemType}
                  </Button>
                )}
              </VStack>
            </AlertDescription>
          )}
        </VStack>
      </HStack>
    </Alert>
  );
};
