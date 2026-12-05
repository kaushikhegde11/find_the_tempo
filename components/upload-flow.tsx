'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { UploadZone } from '@/components/upload-zone'
import { ProcessingState } from '@/components/processing-state'
import { PlatformPickerDialog } from '@/components/platform-picker-dialog'
import { Platform } from '@/components/platform-toggle'
import { useAppContext } from '@/lib/context'
import { extractSongsFromScreenshot, validateImage } from '@/lib/ocr-service'

/**
 * The screenshot upload + OCR flow. Rendered both as a full page (/upload) and
 * inside the intercepting modal. Aborts any in-flight scan when it unmounts
 * (e.g. the modal closes or the user navigates home).
 */
// The modal overlays a page that already has an h1, so it passes headingLevel=2.
export function UploadFlow({ headingLevel = 1 }: { headingLevel?: 1 | 2 } = {}) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2'
  const router = useRouter()
  const { setSongs, selectedPlatforms, setSelectedPlatforms, setScanNotice } = useAppContext()
  const [isProcessing, setIsProcessing] = useState(false)
  const [processingStage, setProcessingStage] = useState(0)
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  // Non-blocking message, e.g. which files were skipped as unsupported.
  const [notice, setNotice] = useState<string | null>(null)
  // Files waiting on the platform picker before the scan starts.
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  // Controls the in-flight OCR request so Cancel / unmount can abort it.
  const abortRef = useRef<AbortController | null>(null)

  // Abort any in-flight scan if this flow unmounts (modal close / navigate away).
  useEffect(() => () => abortRef.current?.abort(), [])

  // Stop an in-flight scan and reset to the empty upload state.
  const cancelProcessing = () => {
    abortRef.current?.abort()
    setIsProcessing(false)
    setProcessingStage(0)
    setUploadedFiles([])
    setError(null)
    setNotice(null)
  }

  // Step 1: validate the dropped files, then open the platform picker.
  // NOTE: Not pushed to the website yet (findthetempo.netlify.app). The live
  // site still rejects the whole batch when any one file is invalid; this
  // version skips only the bad files and carries on with the rest.
  const handleFilesSelected = async (files: File[]) => {
    setError(null)
    setNotice(null)

    const validFiles: File[] = []
    const skipped: string[] = []
    for (const file of files) {
      if (await validateImage(file)) validFiles.push(file)
      else skipped.push(file.name)
    }

    if (validFiles.length === 0) {
      setError('Choose PNG, JPEG or WebP images up to 10 MB each.')
      return
    }

    if (skipped.length > 0) {
      const count = skipped.length === 1 ? '1 file' : `${skipped.length} files`
      setNotice(
        `Skipped ${count} (${skipped.join(', ')}). Only PNG, JPEG or WebP images up to 10 MB each can be read.`
      )
    }

    setPendingFiles(validFiles)
    setPickerOpen(true)
  }

  // Picker cancelled — discard the pending upload, back to the empty zone.
  const handlePickerCancel = () => {
    setPickerOpen(false)
    setPendingFiles([])
    setNotice(null)
  }

  // Picker confirmed — remember the chosen services, then scan.
  const handlePickerConfirm = (platforms: Platform[]) => {
    setSelectedPlatforms(platforms)
    setPickerOpen(false)
    const files = pendingFiles
    setPendingFiles([])
    startScan(files)
  }

  // Step 2: run OCR on the validated files and hand off to results.
  const startScan = async (validFiles: File[]) => {
    if (validFiles.length === 0) return

    setUploadedFiles(validFiles)
    setIsProcessing(true)
    setProcessingStage(0)

    const controller = new AbortController()
    abortRef.current = controller

    try {
      setProcessingStage(1)
      setScanNotice(null)
      const allSongs: any[] = []
      // NOTE: Not pushed to the website yet (findthetempo.netlify.app). The
      // live site drops the whole batch when one screenshot fails. This
      // version keeps the songs already read and reports the failed files.
      const failed: string[] = []
      let lastError: string | null = null
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i]
        try {
          const songs = await extractSongsFromScreenshot(file, controller.signal)
          allSongs.push(...songs)
        } catch (fileError: any) {
          if (fileError?.name === 'AbortError' || controller.signal.aborted) throw fileError
          console.warn('[Upload] Could not read', file.name, fileError)
          failed.push(file.name)
          lastError = fileError?.message || null
          // Over the hourly limit: the rest would be refused too, so stop here.
          if (fileError?.status === 429) {
            failed.push(...validFiles.slice(i + 1).map((f) => f.name))
            break
          }
        }
      }

      if (controller.signal.aborted) return

      if (allSongs.length === 0) {
        setError(
          failed.length > 0
            ? lastError || 'Something went wrong while processing your screenshot.'
            : 'No songs detected in the screenshot. Try a clearer image with visible song names.'
        )
        setIsProcessing(false)
        setUploadedFiles([])
        return
      }

      if (failed.length > 0) {
        const count = failed.length === 1 ? '1 screenshot' : `${failed.length} screenshots`
        setScanNotice(
          `Couldn't read ${count} (${failed.join(', ')}), so ${failed.length === 1 ? 'it is' : 'they are'} not in this list.${lastError ? ` ${lastError}` : ''}`
        )
      }

      setProcessingStage(2)
      setSongs(allSongs)
      router.push('/results')
    } catch (error: any) {
      if (error?.name === 'AbortError' || controller.signal.aborted) return

      console.error('[Upload] Error processing files:', error)
      setError(error.message || 'Something went wrong while processing your screenshot.')
      setIsProcessing(false)
      setProcessingStage(0)
      setUploadedFiles([])
    }
  }

  return (
    <div className="space-y-8">
      {/* Platform picker — choose which services to build links for */}
      <PlatformPickerDialog
        open={pickerOpen}
        initial={selectedPlatforms}
        onConfirm={handlePickerConfirm}
        onCancel={handlePickerCancel}
      />

      <div className="space-y-3 text-center">
        <Heading className="text-2xl font-bold text-foreground sm:text-3xl">
          Upload Your Screenshots
        </Heading>
        <p className="text-sm text-muted-foreground sm:text-base">
          Drop your song list screenshots below, and we&apos;ll extract all the songs automatically.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {notice}
        </div>
      )}

      {!isProcessing && uploadedFiles.length === 0 ? (
        <>
          <UploadZone onFilesSelected={handleFilesSelected} isProcessing={isProcessing} />
          <p className="text-center text-xs text-muted-foreground">
            Your screenshot is read by an AI service and is not saved by this site. Crop out
            anything private first.{' '}
            <Link href="/privacy" className="underline underline-offset-2" target="_blank">
              Privacy policy
            </Link>
          </p>
        </>
      ) : null}

      {isProcessing && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-border bg-muted/30 p-6">
            <ProcessingState
              isProcessing={isProcessing}
              currentStage={processingStage}
              onCancel={cancelProcessing}
              onComplete={() => {
                // Navigation happens in startScan above.
              }}
            />
          </div>

          <p role="status" className="text-center text-sm text-muted-foreground">
            Processing {uploadedFiles.length} screenshot{uploadedFiles.length !== 1 ? 's' : ''}...
          </p>
        </div>
      )}
    </div>
  )
}
