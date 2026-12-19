#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'

import sharp from 'sharp'
import {getWallpaper, setWallpaper} from 'wallpaper'

import {HEIGHT, LOCAL_PANEL_DIR, PADDING, URL_BASE, WIDTH} from './const.js'

fs.mkdirSync(LOCAL_PANEL_DIR, {recursive: true})

function log(message: string): void {
    writeLog(process.stdout, 'info', message)
}

function logError(message: string) {
    writeLog(process.stderr, 'error', message)
}

function writeLog(output: NodeJS.WriteStream, level: 'error' | 'info', message: string) {
    const date = new Date()
    output.write(`[${date.toISOString()} - ${level}] ${message}\n`)
}

function dateToParts(date: Date, separator: '/' | '-'): string {
    return [
        date.getFullYear(),
        (date.getMonth() + 1).toString().padStart(2, '0'),
        date.getDate().toString().padStart(2, '0'),
    ].join(separator)
}

type DownloadOptions = {
    url: string
    target: string
    temporaryFile: string
}

async function downloadImage(options: DownloadOptions): Promise<void> {
    if (fs.existsSync(options.target)) {
        return
    }
    const response = await fetch(options.url, {
        signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status} ${options.url}`)
    }
    if (!response.body) {
        throw new Error(`Response body is null ${options.url}`)
    }
    const stream = fs.createWriteStream(options.temporaryFile)
    await pipeline(Readable.fromWeb(response.body), stream)
    fs.renameSync(options.temporaryFile, options.target)
}

// keep for later, if we need to get the color of the border
type Color = Record<'r' | 'g' | 'b', number>

// async function getBorderColor({data}: {data: Buffer}): Promise<Color> {
async function getBorderColor(input: string): Promise<Color> {
    const image = sharp(await sharp(input).blur(5).toBuffer())
    const stats = await image.stats()
    return stats.dominant
    // const {width, height} = info
    // const heightSides = height - (2 * BLEND_SIZE)
    // const stats = await Promise.all([
    //     image.extract({left: 0, top: 0, width, height: BLEND_SIZE}).stats(),
    //     image.extract({left: 0, top: height - BLEND_SIZE - 1, width, height: BLEND_SIZE}).stats(),
    //     image.extract({left: 0, top: BLEND_SIZE, width: BLEND_SIZE, height: heightSides}).stats(),
    //     image.extract({left: width - BLEND_SIZE - 1, top: BLEND_SIZE, width: BLEND_SIZE, height: heightSides}).stats(),
    // ])
    // return stats.reduce<Color>((acc, {dominant}) => {
    //     console.log(dominant)
    //     acc.r += dominant.r / 4
    //     acc.g += dominant.g / 4
    //     acc.b += dominant.b / 4
    //     return acc
    // }, {r: 0, g: 0, b: 0})
    // const [r, g, b] = (await image.stats()).channels.map((c) => c.mean)
    // return {r: r || 0, g: g || 0, b: b || 0}
}

async function scaleImage(input: string, output: string): Promise<void> {
    if (fs.existsSync(output)) {
        return
    }
    const scaled = sharp(input).resize({
        width: WIDTH - PADDING * 2,
        height: HEIGHT - PADDING * 2,
        // eslint-disable-next-line import-x/no-named-as-default-member
        fit: sharp.fit.inside,
        // eslint-disable-next-line import-x/no-named-as-default-member
        kernel: sharp.kernel.cubic,
    })
    const scaledBuffer = await scaled.toBuffer({resolveWithObject: true})
    const color = await getBorderColor(input)
    const background = sharp({create: {width: WIDTH, height: HEIGHT, channels: 3, background: color}})
    await background.composite([
        {input: scaledBuffer.data},
    ]).toFile(output)
}

async function updatePanel(): Promise<void> {
    const today = new Date()
    const localFileName = dateToParts(today, '-')
    const localScaledFile = path.resolve(LOCAL_PANEL_DIR, `${localFileName}_scaled.webp`)
    const currentWallpaper = (await getWallpaper({screen: 'all'})) as unknown as string[]
    if (currentWallpaper.every((wallpaper) => wallpaper === localScaledFile)) {
        // do nothing if today's panel is already downloaded & set
        return
    }

    const url = `${URL_BASE}/${dateToParts(today, '/')}.webp`
    const localRawFile = path.resolve(LOCAL_PANEL_DIR, `${localFileName}_raw.webp`)
    const temporaryFile = `${localRawFile}.tmp`
    try {
        if (!fs.existsSync(localScaledFile)) {
            await downloadImage({
                url,
                temporaryFile,
                target: localRawFile,
            })
            await scaleImage(localRawFile, localScaledFile)
        }
        await setWallpaper(localScaledFile, {screen: 'all'})
        log(`Set wallpaper to ${localScaledFile}`)
    }
    catch (error) {
        logError(`Error: ${error}`)
    }
    if (fs.existsSync(localScaledFile)) {
        fs.unlinkSync(temporaryFile)
    }
}
await updatePanel()
