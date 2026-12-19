import {
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders as useProviders,
} from "@get-bb/plugin-sdk/app";
import { cn } from "@/lib/utils";

/**
 * The agent provider a thread runs on, drawn from bb's own provider cache so
 * every configured provider (including plugin-installed ACP agents) gets its
 * real mark and an unknown id falls back to a neutral code glyph.
 */
export function ProviderGlyph({
  providerId,
  className,
}: {
  providerId: string;
  className?: string;
}) {
  const { providers } = useProviders();
  const known = providers.find((provider) => provider.id === providerId);
  return (
    <span
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center text-muted-foreground/75",
        className,
      )}
      title={known?.displayName ?? providerId}
    >
      <ProviderIcon
        providerKind="agent"
        provider={known ?? { id: providerId }}
        fallback="Code"
        className="size-3.5 text-muted-foreground/75"
        aria-hidden
      />
    </span>
  );
}
