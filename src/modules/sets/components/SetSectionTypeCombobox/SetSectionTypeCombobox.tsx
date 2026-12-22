import { useState } from "react";
import { Plus } from "@phosphor-icons/react/dist/ssr";
import { toast } from "sonner";

import { Button } from "@components/ui/button";
import { Combobox, type ComboboxOption } from "@components/ui/combobox";
import { CommandGroup } from "@components/ui/command";
import { Input } from "@components/ui/input";
import { useSectionTypesOptions } from "@modules/sets/hooks/useSetSectionTypes";
import { trpc } from "@lib/trpc";
import { cn } from "@lib/utils";

export type SetSectionTypeComboboxProps = {
  /** Available set section type options */
  options?: ComboboxOption[];

  /** Currently selected value */
  value: ComboboxOption | null;

  /** Callback when value changes */
  onChange: (value: ComboboxOption | null) => void;

  /** Whether the combobox is loading */
  loading?: boolean;

  /** Whether the combobox is disabled */
  disabled?: boolean;

  /** Organization ID for creating new section types */
  organizationId: string;

  /** Optional text styles to apply to the combobox */
  textStyles?: string;

  /** Placeholder text */
  placeholder?: string;

  /** Optional callback after a new section type is created */
  onCreateSuccess?: (newSectionType: { id: string; name: string }) => void;
};

export const SetSectionTypeCombobox: React.FC<SetSectionTypeComboboxProps> = ({
  options,
  value,
  onChange,
  loading = false,
  disabled = false,
  organizationId,
  textStyles = "text-slate-700",
  placeholder = "Add a set section",
  onCreateSuccess,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [newSetSectionInputValue, setNewSetSectionInputValue] =
    useState<string>("");

  const createSetSectionTypeMutation = trpc.setSectionType.create.useMutation();
  const apiUtils = trpc.useUtils();

  const {
    options: setSectionTypesOptions,
    isLoading: isSetSectionTypesQueryLoading,
    error: setSectionTypesQueryError,
  } = useSectionTypesOptions(organizationId);

  const handleCreateNewSetSectionType = async () => {
    const trimmedInput = newSetSectionInputValue.trim();

    if (!trimmedInput) return;

    try {
      const [newSetSectionType] =
        await createSetSectionTypeMutation.mutateAsync({
          name: trimmedInput,
          organizationId,
        });

      if (!newSetSectionType) {
        throw new Error("No section type was returned");
      }

      onCreateSuccess?.(newSetSectionType);
      onChange({ id: newSetSectionType.id, label: newSetSectionType.name });
      setIsOpen(false);
      setNewSetSectionInputValue("");
      toast.success(`${newSetSectionType.name} set section type created`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      toast.error(`Could not create section type: ${message}`);
      return;
    }

    await apiUtils.setSectionType.getTypes
      .invalidate({ organizationId }, undefined, { throwOnError: true })
      .catch(() => {
        toast.warning(
          "Section type created. Refresh the page to see all section types.",
        );
      });
  };

  return (
    <Combobox
      placeholder={placeholder}
      options={options ?? setSectionTypesOptions}
      value={value}
      onChange={onChange}
      open={isOpen}
      setOpen={setIsOpen}
      loading={loading ?? isSetSectionTypesQueryLoading}
      disabled={disabled ?? setSectionTypesQueryError}
      textStyles={cn(textStyles)}
    >
      <CommandGroup heading="Create new section type">
        <div
          className={cn(
            "flex gap-2",
            "data-[selected='true']:bg-accent data-[selected=true]:text-accent-foreground relative cursor-default items-center gap-2 rounded-sm px-2 py-2 text-sm outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
          )}
        >
          <Input
            size="small"
            className="flex-1"
            value={newSetSectionInputValue}
            onChange={(changeEvent) =>
              setNewSetSectionInputValue(changeEvent.target.value)
            }
            onKeyDown={async (e) => {
              if (
                e.key === "Enter" &&
                newSetSectionInputValue.trim() !== "" &&
                !createSetSectionTypeMutation.isPending
              ) {
                e.preventDefault();
                await handleCreateNewSetSectionType();
              }
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            className="grow-0"
            onClick={handleCreateNewSetSectionType}
            isLoading={createSetSectionTypeMutation.isPending}
            disabled={
              newSetSectionInputValue === "" ||
              createSetSectionTypeMutation.isPending
            }
          >
            <Plus />
            Create
          </Button>
        </div>
      </CommandGroup>
    </Combobox>
  );
};
