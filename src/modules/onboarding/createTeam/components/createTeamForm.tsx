"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { type z } from "zod";

import { logger } from "@lib/loggers/logger";
import { trpc } from "@lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { insertOrganizationSchema } from "@/lib/types/zod";

export type CreateTeamFormFields = z.infer<typeof insertOrganizationSchema>;

export const CreateTeamForm: React.FC = () => {
  const { isLoaded: isAuthLoaded, isSignedIn } = useAuth();

  const router = useRouter();
  useEffect(() => {
    if (isAuthLoaded && !isSignedIn) {
      router.push("/sign-in");
    }
  }, [isAuthLoaded, isSignedIn, router]);

  const createTeamForm = useForm<CreateTeamFormFields>({
    resolver: zodResolver(insertOrganizationSchema),
    defaultValues: {
      name: "",
      slug: "",
    },
    mode: "onBlur",
  });

  const apiUtils = trpc.useUtils();
  const createOrganizationMutation = trpc.organization.create.useMutation();
  const {
    formState: { isDirty, isValid },
    setError,
  } = createTeamForm;

  // A second submit would drop the first one's redirect to the new team.
  const isCreatingTeam =
    createOrganizationMutation.isPending ||
    createOrganizationMutation.isSuccess;
  const shouldSubmitBeDisabled = !isDirty || !isValid || isCreatingTeam;

  const handleCreateTeamSubmit = (formValues: CreateTeamFormFields) => {
    createOrganizationMutation.mutate(formValues, {
      async onSuccess(data) {
        const [newOrganization] = data;
        // The navigation still has the user's data from before they had a team.
        await apiUtils.user.getUser.invalidate();
        router.push(`/${newOrganization!.id}`);
      },
      onError(error) {
        // FIXME: migrating to zod 4 has apparently broken the form validation
        logger.info(
          "🚀 ~ createTeamForm.tsx:80 ~ handleCreateTeamSubmit ~ error:",
          JSON.stringify({ error }, null, 2),
        );
        // if (error.data?.zodError?.fieldErrors) {
        //   const fieldErrors = error.data.zodError.fieldErrors as Partial<
        //     Record<keyof CreateTeamFormFields, string[]>
        //   >;
        //   const fieldNames = Object.keys(
        //     fieldErrors,
        //   ) as (keyof CreateTeamFormFields)[];
        //   if (fieldNames.length > 0) {
        //     const fieldName = fieldNames[0];
        //     const errorsForField = fieldErrors[fieldName];
        //     if (errorsForField && errorsForField.length > 0) {
        //       const [fieldError] = errorsForField;
        //       setError(fieldName, { type: "manual", message: fieldError });
        //     }
        //   }
        // }
      },
    });
  };

  return (
    <Form {...createTeamForm}>
      <form
        onSubmit={createTeamForm.handleSubmit((formValues) =>
          handleCreateTeamSubmit(formValues),
        )}
        className="m-auto flex max-w-md flex-col gap-4 rounded border border-slate-200 p-4 shadow-sm"
      >
        <FormField
          control={createTeamForm.control}
          name="name"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Team name *</FormLabel>
              <FormControl>
                <Input type="text" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={createTeamForm.control}
          name="slug"
          render={({ field }) => (
            <FormItem>
              <FormLabel>Team URL *</FormLabel>
              <FormControl>
                {/* TODO: update onChange method to filter input for only URL-safe characters */}
                <Input type="text" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button
          isLoading={isCreatingTeam}
          disabled={shouldSubmitBeDisabled}
          type="submit"
        >
          Create team
        </Button>
      </form>
    </Form>
  );
};
