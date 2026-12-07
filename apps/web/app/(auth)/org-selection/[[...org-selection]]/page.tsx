import React, { Suspense } from "react";
import { OrgSelectionView } from "@/app/(auth)/_components/ui/views/org-selection-view";
import { AuthCardSkeleton } from "@/components/loading-skeletons";

export const dynamic = "force-dynamic";

const Page = () => {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <OrgSelectionView />
    </Suspense>
  );
};

export default Page;
