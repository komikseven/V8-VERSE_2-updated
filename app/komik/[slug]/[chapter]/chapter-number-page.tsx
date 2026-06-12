"use client"

import { use } from "react"
import useSWR from "swr"
import { getChapterBySlugAndNumber } from "@/lib/api"
import { Reader } from "@/components/reader"

export default function ChapterPage({
  params,
}: {
  params: Promise<{ slug: string; chapter: string }>
}) {
  const { slug, chapter } = use(params)

  // chapter param = "chapter-64" → nomor = "64"
  const number = chapter.replace(/^chapter-/i, "")

  const { data, error, isLoading } = useSWR(
    ["chapter-by-slug", slug, number],
    () => getChapterBySlugAndNumber(slug, number),
    { revalidateOnFocus: false },
  )

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <p>Chapter tidak ditemukan.</p>
        <a href={`/manga/${slug}`} className="text-primary text-sm hover:underline">
          Kembali ke detail komik
        </a>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <Reader id={data.id} />
    </div>
  )
}
