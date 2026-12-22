import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@components/ui/form";
import { Input } from "@components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@components/ui/select";
import { logger } from "@lib/loggers/logger";
import { sanitizeInput } from "@lib/string";
import { trpc } from "@lib/trpc";
import { insertSongSchema } from "@lib/types/zod";
import { Textarea } from "@/components/ui/textarea";
import { songKeys } from "@/lib/constants";
import { formatSongKey } from "@/lib/string/formatSongKey";

const createSongFormSchema = insertSongSchema
  .pick({
    name: true,
  })
  .extend({
    /**
     * by default, zod thinks preferred key and notes are nullable which causes type issues.
     * these fields have been manually re-defined to omit the nullable
     */
    preferredKey: z.enum(songKeys),
    notes: z.string().optional(),
  });

type CreateSongFormFields = z.infer<typeof createSongFormSchema>;

type CreateSongFormProps = {
  onSubmit: () => void;
};

export const CreateSongForm: React.FC<CreateSongFormProps> = ({ onSubmit }) => {
  const router = useRouter();
  const { userId } = useAuth();

  const createSongForm = useForm<CreateSongFormFields>({
    resolver: zodResolver(createSongFormSchema),
    defaultValues: {
      name: "",
      preferredKey: undefined,
      notes: "",
    },
    mode: "onChange",
  });

  const createSongMutation = trpc.song.create.useMutation();

  const {
    data: userData,
    isError: isGetUserQueryError,
    isLoading: isGetUserQueryLoading,
  } = trpc.user.getUser.useQuery(
    {
      userId: userId!,
    },
    {
      enabled: !!userId,
    },
  );

  if (!userId) {
    return null;
  }

  const handleCreateSongSubmit = async (formValues: CreateSongFormFields) => {
    const toastId = toast.loading("Creating song...");
    const { name, preferredKey, notes } = formValues;

    // attempt to create song
    if (!isGetUserQueryError && userData) {
      const organizationMembership = userData.memberships[0];
      if (!organizationMembership) {
        return;
      }

      try {
        const data = await createSongMutation.mutateAsync({
          name,
          preferredKey,
          notes: sanitizeInput(notes ?? "") || null,
          organizationId: organizationMembership.organizationId,
          createdBy: userData.id,
          isArchived: false,
        });

        logger.info("🤖 [createSongMutation/onSuccess] ~ data:", data);
        const [newSong] = data;

        if (!newSong) {
          toast.warning("Song was created, but no song details were returned", {
            id: toastId,
          });
          return;
        }

        toast.success("Song was created", { id: toastId });
        router.push(
          `/${organizationMembership.organizationId}/songs/${newSong.id}`,
        );
      } catch (error) {
        logger.info("🤖 [createSongMutation/onError] ~ error:", error);

        const errorMessage =
          error instanceof Error ? error.message : "Unknown error";

        toast.error(`Could not create song: ${errorMessage}`, {
          id: toastId,
        });
        return;
      }
    }

    // close the dialog
    onSubmit?.();
  };

  const {
    formState: { isDirty, isSubmitting, isValid },
  } = createSongForm;

  const shouldSubmitBeDisabled =
    !isDirty ||
    !isValid ||
    isSubmitting ||
    isGetUserQueryLoading ||
    isGetUserQueryError ||
    !userData;

  return (
    <Form {...createSongForm}>
      <form
        onSubmit={createSongForm.handleSubmit(handleCreateSongSubmit)}
        className="mx-6 flex flex-col gap-8 pb-8 min-[1025px]:mx-0"
      >
        <FormField
          control={createSongForm.control}
          name="name"
          render={({ field }) => (
            <FormItem className="flex flex-col gap-2">
              <FormLabel>Song name *</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
            </FormItem>
          )}
        />
        <FormField
          control={createSongForm.control}
          name="preferredKey"
          render={({ field }) => (
            <FormItem className="flex flex-col gap-2">
              <FormLabel>Preferred key *</FormLabel>
              <FormControl>
                <Select
                  onValueChange={field.onChange}
                  defaultValue={field.value}
                >
                  <SelectTrigger aria-label="Preferred key *">
                    <SelectValue placeholder="Select preferred key..." />
                  </SelectTrigger>
                  <SelectContent>
                    {songKeys.map((key) => (
                      <SelectItem key={key} value={key}>
                        {formatSongKey(key)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormControl>
            </FormItem>
          )}
        />
        <FormField
          control={createSongForm.control}
          name="notes"
          render={({ field }) => (
            <FormItem className="flex flex-col gap-2">
              <FormLabel>Song notes</FormLabel>
              <FormControl>
                <Textarea {...field} />
              </FormControl>
            </FormItem>
          )}
        />
        <Button
          className="w-full"
          type="submit"
          isLoading={isSubmitting}
          disabled={shouldSubmitBeDisabled}
        >
          Create song
        </Button>
      </form>
    </Form>
  );
};
