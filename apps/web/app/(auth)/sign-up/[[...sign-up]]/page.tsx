import { SignUpView } from "@/app/(auth)/_components/ui/views/sign-up-view";
import { AuthCardSkeleton } from "@/components/loading-skeletons";
import React, { Suspense } from "react";

export const dynamic = "force-dynamic";

const Page = () => {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignUpView />
    </Suspense>
  );
};

export default Page;
