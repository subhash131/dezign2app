import { SignInView } from "@/app/(auth)/_components/ui/views/sign-in-view";
import { AuthCardSkeleton } from "@/components/loading-skeletons";
import React, { Suspense } from "react";

export const dynamic = "force-dynamic";

const Page = () => {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignInView />
    </Suspense>
  );
};

export default Page;
